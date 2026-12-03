-- Versioned snapshots for Product Certificate Requests.
-- Chat-only updates do not create a new version.
CREATE TABLE IF NOT EXISTS public.product_certificate_request_history (
  LIKE public.product_certificate_request INCLUDING DEFAULTS INCLUDING CONSTRAINTS
);

ALTER TABLE public.product_certificate_request_history
  ADD COLUMN IF NOT EXISTS history_id text NOT NULL DEFAULT gen_random_uuid()::text,
  ADD COLUMN IF NOT EXISTS version_number integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS version_label text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS version_created_at timestamp with time zone NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS operation text NOT NULL DEFAULT 'SNAPSHOT',
  ADD COLUMN IF NOT EXISTS version_history jsonb NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.product_certificate_request_history'::regclass
      AND conname = 'product_certificate_request_history_pkey'
  ) THEN
    ALTER TABLE public.product_certificate_request_history
      ADD CONSTRAINT product_certificate_request_history_pkey PRIMARY KEY (history_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.product_certificate_request_history'::regclass
      AND conname = 'product_certificate_request_history_id_version_unique'
  ) THEN
    ALTER TABLE public.product_certificate_request_history
      ADD CONSTRAINT product_certificate_request_history_id_version_unique UNIQUE (id, version_number);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.product_certificate_request_history'::regclass
      AND conname = 'product_certificate_request_history_version_number_check'
  ) THEN
    ALTER TABLE public.product_certificate_request_history
      ADD CONSTRAINT product_certificate_request_history_version_number_check CHECK (version_number > 0);
  END IF;
END;
$$;

REVOKE ALL ON TABLE public.product_certificate_request_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.product_certificate_request_history TO anon, authenticated;

CREATE INDEX IF NOT EXISTS product_certificate_request_history_id_created_at_idx
  ON public.product_certificate_request_history (id, version_created_at DESC);

UPDATE public.product_certificate_request_history AS history
SET version_history = to_jsonb(history) - ARRAY[
  'history_id',
  'version_number',
  'version_label',
  'version_created_at',
  'operation',
  'version_history',
  'messages'
]
WHERE history.version_history = '{}'::jsonb;

INSERT INTO public.product_certificate_request_history
SELECT (
  jsonb_populate_record(
    NULL::public.product_certificate_request_history,
    to_jsonb(request) || jsonb_build_object(
      'history_id', gen_random_uuid()::text,
      'version_number', next_version.version_number,
      'version_label',
        COALESCE(NULLIF(request.product_certificate_request_number::text, ''), request.id::text)
        || '_v' || next_version.version_number,
      'version_created_at', statement_timestamp(),
      'operation', 'SNAPSHOT',
      'version_history', to_jsonb(request) - ARRAY['messages']
    )
  )
).*
FROM public.product_certificate_request AS request
CROSS JOIN LATERAL (
  SELECT COALESCE(MAX(history.version_number), 0) + 1 AS version_number
  FROM public.product_certificate_request_history AS history
  WHERE history.id = request.id
) AS next_version
WHERE NOT EXISTS (
  SELECT 1
  FROM public.product_certificate_request_history AS history
  WHERE history.id = request.id
);

CREATE OR REPLACE FUNCTION public.save_product_certificate_request_version()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  source_row public.product_certificate_request%ROWTYPE;
  next_version integer;
BEGIN
  IF TG_OP = 'UPDATE'
     AND (
       to_jsonb(NEW) - ARRAY['updated_at', 'messages']
     ) = (
       to_jsonb(OLD) - ARRAY['updated_at', 'messages']
     ) THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'DELETE' THEN
    source_row := OLD;
  ELSE
    source_row := NEW;
  END IF;

  SELECT COALESCE(MAX(version_number), 0) + 1
  INTO next_version
  FROM public.product_certificate_request_history
  WHERE id = source_row.id;

  INSERT INTO public.product_certificate_request_history
  SELECT (
    jsonb_populate_record(
      NULL::public.product_certificate_request_history,
      to_jsonb(source_row) || jsonb_build_object(
        'history_id', gen_random_uuid()::text,
        'version_number', next_version,
        'version_label',
          COALESCE(NULLIF(source_row.product_certificate_request_number::text, ''), source_row.id::text)
          || '_v' || next_version,
        'version_created_at', statement_timestamp(),
        'operation', TG_OP,
        'version_history', to_jsonb(source_row) - ARRAY['messages']
      )
    )
  ).*;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.save_product_certificate_request_version() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  history_trigger record;
BEGIN
  FOR history_trigger IN
    SELECT tgname
    FROM pg_trigger
    WHERE tgrelid = 'public.product_certificate_request'::regclass
      AND tgfoid = 'public.save_product_certificate_request_version()'::regprocedure
      AND NOT tgisinternal
  LOOP
    EXECUTE format('DROP TRIGGER %I ON public.product_certificate_request', history_trigger.tgname);
  END LOOP;
END;
$$;

CREATE TRIGGER save_product_certificate_request_version
AFTER INSERT OR UPDATE OR DELETE ON public.product_certificate_request
FOR EACH ROW
EXECUTE FUNCTION public.save_product_certificate_request_version();
