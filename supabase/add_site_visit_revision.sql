ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS site_visit_revision jsonb NULL,
  ADD COLUMN IF NOT EXISTS revision_remarks text NULL,
  ADD COLUMN IF NOT EXISTS site_visit_stage_entered_by_id text NULL;

DO $$
BEGIN
  IF to_regclass('public.appointments_history') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.appointments_history ADD COLUMN IF NOT EXISTS site_visit_revision jsonb NULL';
    EXECUTE 'ALTER TABLE public.appointments_history ADD COLUMN IF NOT EXISTS revision_remarks text NULL';
    EXECUTE 'ALTER TABLE public.appointments_history ADD COLUMN IF NOT EXISTS site_visit_stage_entered_by_id text NULL';
  END IF;
END;
$$;

WITH revision_statuses AS (
  SELECT
    id,
    CASE site_visit_revision->>'decision'
      WHEN 'PENDING' THEN 'REVISION REQUESTED BY ' ||
        COALESCE(NULLIF(site_visit_revision->>'requested_by_name', ''), NULLIF(site_visit_revision->>'requested_by_id', ''), 'UNKNOWN USER')
      WHEN 'ACCEPTED' THEN 'REVISION ACCEPTED BY ' ||
        COALESCE(NULLIF(site_visit_revision->>'decided_by_name', ''), NULLIF(site_visit_revision->>'decided_by_id', ''), 'UNKNOWN USER')
      WHEN 'DECLINED' THEN 'REVISION REJECTED BY ' ||
        COALESCE(NULLIF(site_visit_revision->>'decided_by_name', ''), NULLIF(site_visit_revision->>'decided_by_id', ''), 'UNKNOWN USER')
    END AS status
  FROM public.appointments
  WHERE jsonb_typeof(site_visit_revision) = 'object'
    AND site_visit_revision->>'decision' IN ('PENDING', 'ACCEPTED', 'DECLINED')
    AND (
      status LIKE 'REVISION %'
      OR (
        site_visit_revision->>'decision' = 'PENDING'
        AND status = site_visit_revision->>'current_status'
      )
      OR (
        site_visit_revision->>'decision' = 'ACCEPTED'
        AND status = site_visit_revision->>'previous_status'
      )
      OR (
        site_visit_revision->>'decision' = 'DECLINED'
        AND status = site_visit_revision->>'current_status'
      )
    )
)
UPDATE public.appointments AS appointment
SET status = revision_statuses.status
FROM revision_statuses
WHERE appointment.id = revision_statuses.id
  AND appointment.status IS DISTINCT FROM revision_statuses.status;
