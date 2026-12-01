import { FileText } from "lucide-react";
import { getSiteVisitNoteViewerUrl, parseSiteVisitNotes } from "@/lib/site-visit-notes";

export function SiteVisitNotesDisplay({ value }: { value: unknown }) {
  const notes = parseSiteVisitNotes(value);
  if (!notes.text && notes.attachments.length === 0) return null;

  return (
    <div className="space-y-2">
      {notes.text && <p className="whitespace-pre-wrap break-words">{notes.text}</p>}
      {notes.attachments.length > 0 && (
        <ul className="space-y-1">
          {notes.attachments.map((attachment, index) => (
            <li key={`${attachment.url}-${index}`}>
              <a
                href={getSiteVisitNoteViewerUrl(attachment.url)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-medium text-blue-700 underline"
              >
                <FileText className="size-3.5 shrink-0" />
                {attachment.name}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
