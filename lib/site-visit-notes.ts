export type SiteVisitNoteAttachment = {
  name: string;
  url: string;
};

export type SiteVisitNotes = {
  text: string;
  attachments: SiteVisitNoteAttachment[];
};

const SITE_VISIT_NOTES_FORMAT = "site-visit-notes-v1";

export function getSiteVisitNoteViewerUrl(url: string): string {
  return `https://docs.google.com/gview?embedded=1&url=${encodeURIComponent(url)}`;
}

export function parseSiteVisitNotes(value: unknown): SiteVisitNotes {
  if (typeof value !== "string" || !value) return { text: "", attachments: [] };

  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object") return { text: value, attachments: [] };
    const record = parsed as Record<string, unknown>;
    if (record.format !== SITE_VISIT_NOTES_FORMAT) return { text: value, attachments: [] };

    const attachments = Array.isArray(record.attachments)
      ? record.attachments.flatMap((item): SiteVisitNoteAttachment[] => {
        if (!item || typeof item !== "object") return [];
        const attachment = item as Record<string, unknown>;
        if (typeof attachment.name !== "string" || typeof attachment.url !== "string") return [];
        try {
          if (new URL(attachment.url).protocol !== "https:") return [];
        } catch {
          return [];
        }
        return [{ name: attachment.name, url: attachment.url }];
      })
      : [];

    return {
      text: typeof record.text === "string" ? record.text : "",
      attachments,
    };
  } catch {
    return { text: value, attachments: [] };
  }
}

export function serializeSiteVisitNotes(
  text: string,
  attachments: SiteVisitNoteAttachment[],
): string {
  if (attachments.length === 0) return text;
  return JSON.stringify({
    format: SITE_VISIT_NOTES_FORMAT,
    text,
    attachments,
  });
}
