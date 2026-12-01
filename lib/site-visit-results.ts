import type { SiteVisitNoteAttachment } from "@/lib/site-visit-notes";

export type SiteVisitEngineerResult = {
  referenceId: string;
  name: string;
  notes: string;
  submittedAt: string;
  attachments?: SiteVisitNoteAttachment[];
};

export type SiteVisitResultProgress = {
  assignedReferences: string[];
  reports: SiteVisitEngineerResult[];
  legacyNotes: string;
  submittedCount: number;
  totalAssigned: number;
  allSubmitted: boolean;
  hasAnyResult: boolean;
};

const RESULT_FORMAT = "site-visit-engineer-results-v1";

function normalizedReference(value: string): string {
  return value.trim().toUpperCase();
}

function assignedReferences(value: unknown): string[] {
  const values = Array.isArray(value)
    ? value.flatMap((item) => typeof item === "string" ? item.split(",") : [])
    : typeof value === "string"
      ? value.split(",")
      : [];
  const seen = new Set<string>();
  return values.map((item) => item.trim()).filter((item) => {
    const key = normalizedReference(item);
    if (!key || key === "UNASSIGNED" || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function parseResultRecord(value: unknown): {
  reports: SiteVisitEngineerResult[];
  legacyNotes: string;
} {
  if (typeof value !== "string" || !value.trim()) return { reports: [], legacyNotes: "" };

  try {
    const parsed: unknown = JSON.parse(value);
    const record = parsed && typeof parsed === "object"
      ? parsed as Record<string, unknown>
      : null;
    if (
      record?.format === RESULT_FORMAT &&
      Array.isArray(record.reports)
    ) {
      const reports = record.reports.flatMap((item): SiteVisitEngineerResult[] => {
        if (!item || typeof item !== "object") return [];
        const report = item as Record<string, unknown>;
        if (
          typeof report.referenceId !== "string" ||
          typeof report.notes !== "string" ||
          !report.referenceId.trim() ||
          !report.notes.trim()
        ) return [];
        return [{
          referenceId: report.referenceId.trim(),
          name: typeof report.name === "string" ? report.name.trim() : "",
          notes: report.notes,
          submittedAt: typeof report.submittedAt === "string" ? report.submittedAt : "",
          attachments: Array.isArray(report.attachments)
            ? report.attachments.flatMap((item): SiteVisitNoteAttachment[] => {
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
            : [],
        }];
      });
      return {
        reports,
        legacyNotes: typeof record.legacyNotes === "string" ? record.legacyNotes : "",
      };
    }
  } catch {
    return { reports: [], legacyNotes: value };
  }

  return { reports: [], legacyNotes: value };
}

export function getSiteVisitResultProgress(
  value: unknown,
  pic: unknown,
): SiteVisitResultProgress {
  const { reports: storedReports, legacyNotes } = parseResultRecord(value);
  const assigned = assignedReferences(pic);
  const assignedKeys = new Set(assigned.map(normalizedReference));
  const reports = assigned.length > 0
    ? storedReports.filter((report) => assignedKeys.has(normalizedReference(report.referenceId)))
    : storedReports;

  if (legacyNotes.trim() && assigned.length === 1 && reports.length === 0) {
    reports.push({
      referenceId: assigned[0],
      name: "Previously submitted result",
      notes: legacyNotes,
      submittedAt: "",
    });
  }

  const submittedKeys = new Set(reports.map((report) => normalizedReference(report.referenceId)));
  const submittedCount = assigned.filter((referenceId) =>
    submittedKeys.has(normalizedReference(referenceId))
  ).length;

  return {
    assignedReferences: assigned,
    reports,
    legacyNotes,
    submittedCount,
    totalAssigned: assigned.length,
    allSubmitted: assigned.length > 0 && submittedCount === assigned.length,
    hasAnyResult: storedReports.length > 0 || Boolean(legacyNotes.trim()),
  };
}

export function hasSiteVisitResultFrom(value: unknown, pic: unknown, referenceId: string): boolean {
  const progress = getSiteVisitResultProgress(value, pic);
  const target = normalizedReference(referenceId);
  return progress.reports.some((report) => normalizedReference(report.referenceId) === target);
}

export function appendSiteVisitEngineerResult(
  value: unknown,
  result: SiteVisitEngineerResult,
): string {
  const { reports, legacyNotes } = parseResultRecord(value);
  const target = normalizedReference(result.referenceId);
  if (reports.some((report) => normalizedReference(report.referenceId) === target)) {
    throw new Error("This engineer has already submitted a Site Visit result.");
  }

  return JSON.stringify({
    format: RESULT_FORMAT,
    reports: [...reports, result],
    ...(legacyNotes ? { legacyNotes } : {}),
  });
}

export function formatSiteVisitEngineerResults(value: unknown, pic: unknown): string {
  const progress = getSiteVisitResultProgress(value, pic);
  const formattedReports = progress.reports.map((report, index) =>
    `Co-Engineer Result ${index + 1}\n${report.notes}`
  );
  const legacyNotesAreReport = progress.totalAssigned === 1 &&
    progress.reports.some((report) => report.name === "Previously submitted result");
  if (progress.legacyNotes && !legacyNotesAreReport) {
    formattedReports.unshift(`Previous visit confirmation\n${progress.legacyNotes}`);
  }
  return formattedReports.join("\n\n");
}
