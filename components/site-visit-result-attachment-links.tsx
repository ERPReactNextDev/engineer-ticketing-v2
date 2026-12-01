import { Paperclip } from "lucide-react";
import { getSiteVisitNoteViewerUrl, type SiteVisitNoteAttachment } from "@/lib/site-visit-notes";

export function SiteVisitResultAttachmentLinks({ attachments }: { attachments?: SiteVisitNoteAttachment[] }) {
  if (!attachments?.length) return null;

  return (
    <ul className="mt-2 space-y-1">
      {attachments.map((attachment, index) => (
        <li key={`${attachment.url}-${index}`}>
          <a
            href={getSiteVisitNoteViewerUrl(attachment.url)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 font-medium text-blue-700 underline"
          >
            <Paperclip size={12} />
            {attachment.name}
          </a>
        </li>
      ))}
    </ul>
  );
}
