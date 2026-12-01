export const SITE_VISIT_WORKFLOW_CUTOVER = Date.parse("2026-11-28T00:00:00+08:00");

export const LEGACY_SITE_VISIT_STATUSES = ["PENDING", "CONFIRMED", "COMPLETED", "CANCELLED"] as const;

export const NEW_SITE_VISIT_STATUSES = [
  "SITE VISIT FORWARD TO TSM",
  "SITE VISIT FORWARD TO SALES HEAD",
  "SITE VISIT FORWARD TO ENGINEERING MANAGER",
  "SITE VISIT FORWARD TO CO-ENGINEERS",
  "SITE VISIT WAITING FOR RESULTS OF OTHER CO-ENGINEERS",
  "SITE VISIT RESULT FORWARD TO ENGINEERING LEADER",
  "SITE VISIT RESULT ACKNOWLEDGED BY ENGINEERING LEADER",
  "SITE VISIT RESULT ACKNOWLEDGED BY ENGINEERING MANAGER",
  "SITE VISIT RESULT FORWARD TO SALES",
  "SITE VISIT CANCELLED",
] as const;

export const NEW_SITE_VISIT_WORKFLOW_STEPS = [
  "SITE VISIT FORWARD TO TSM",
  "SITE VISIT FORWARD TO SALES HEAD",
  "SITE VISIT FORWARD TO ENGINEERING MANAGER",
  "SITE VISIT FORWARD TO CO-ENGINEERS",
  "SITE VISIT WAITING FOR RESULTS OF OTHER CO-ENGINEERS",
  "SITE VISIT RESULT FORWARD TO ENGINEERING LEADER",
  "SITE VISIT RESULT ACKNOWLEDGED BY ENGINEERING LEADER",
  "SITE VISIT RESULT FORWARD TO SALES",
] as const;

export type SiteVisitRevisionDecision = "PENDING" | "ACCEPTED" | "DECLINED";
export type SiteVisitRevisionDecisionRole =
  | "TSM"
  | "SALES_MANAGER"
  | "ENGINEERING_MANAGER"
  | "CO_ENGINEER"
  | "ENGINEERING_LEADER"
  | "SALES_REVIEWER";

export type SiteVisitRevision = {
  decision: SiteVisitRevisionDecision;
  decision_role?: SiteVisitRevisionDecisionRole;
  current_status: string;
  previous_status: string;
  previous_owner_id: string;
  return_stage_entered_by_id?: string | null;
  requested_by_id: string;
  requested_by_name: string;
  requested_at: string;
  reason: string;
  decided_by_id?: string;
  decided_by_name?: string;
  decided_at?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSiteVisitRevisionDecisionRole(value: unknown): value is SiteVisitRevisionDecisionRole {
  return value === "TSM" ||
    value === "SALES_MANAGER" ||
    value === "ENGINEERING_MANAGER" ||
    value === "CO_ENGINEER" ||
    value === "ENGINEERING_LEADER" ||
    value === "SALES_REVIEWER";
}

export function getSiteVisitRevisionDecisionRole(status: string): SiteVisitRevisionDecisionRole | null {
  const normalizedStatus = status.toUpperCase().trim();
  const roles: Record<string, SiteVisitRevisionDecisionRole> = {
    "SITE VISIT FORWARD TO TSM": "TSM",
    "SITE VISIT FORWARD TO SALES HEAD": "SALES_MANAGER",
    "SITE VISIT FORWARD TO ENGINEERING MANAGER": "ENGINEERING_MANAGER",
    "SITE VISIT FORWARD TO CO-ENGINEERS": "CO_ENGINEER",
    "SITE VISIT WAITING FOR RESULTS OF OTHER CO-ENGINEERS": "CO_ENGINEER",
    "SITE VISIT RESULT FORWARD TO ENGINEERING LEADER": "ENGINEERING_LEADER",
    "SITE VISIT RESULT ACKNOWLEDGED BY ENGINEERING LEADER": "ENGINEERING_MANAGER",
    "SITE VISIT RESULT ACKNOWLEDGED BY ENGINEERING MANAGER": "SALES_REVIEWER",
    "SITE VISIT RESULT FORWARD TO SALES": "SALES_REVIEWER",
  };
  return roles[normalizedStatus] ?? null;
}

export function parseSiteVisitRevision(value: unknown): SiteVisitRevision | null {
  if (!isRecord(value)) return null;
  const decision = value.decision;
  if (decision !== "PENDING" && decision !== "ACCEPTED" && decision !== "DECLINED") return null;
  if (
    typeof value.current_status !== "string" ||
    typeof value.previous_status !== "string" ||
    typeof value.previous_owner_id !== "string" ||
    typeof value.requested_by_id !== "string" ||
    typeof value.requested_by_name !== "string" ||
    typeof value.requested_at !== "string" ||
    typeof value.reason !== "string"
  ) return null;

  return {
    decision,
    ...(isSiteVisitRevisionDecisionRole(value.decision_role)
      ? { decision_role: value.decision_role }
      : {}),
    current_status: value.current_status,
    previous_status: value.previous_status,
    previous_owner_id: value.previous_owner_id,
    ...(typeof value.return_stage_entered_by_id === "string" || value.return_stage_entered_by_id === null
      ? { return_stage_entered_by_id: value.return_stage_entered_by_id }
      : {}),
    requested_by_id: value.requested_by_id,
    requested_by_name: value.requested_by_name,
    requested_at: value.requested_at,
    reason: value.reason,
    ...(typeof value.decided_by_id === "string" ? { decided_by_id: value.decided_by_id } : {}),
    ...(typeof value.decided_by_name === "string" ? { decided_by_name: value.decided_by_name } : {}),
    ...(typeof value.decided_at === "string" ? { decided_at: value.decided_at } : {}),
  };
}

export function getSiteVisitWorkflowStatus(status: string, revisionValue: unknown): string {
  const normalizedStatus = status.toUpperCase().trim() || "PENDING";
  if (!normalizedStatus.startsWith("REVISION ")) return normalizedStatus;

  const revision = parseSiteVisitRevision(revisionValue);
  if (!revision) return normalizedStatus;
  const workflowStatus = revision.decision === "ACCEPTED"
    ? revision.previous_status
    : revision.current_status;
  return workflowStatus.toUpperCase().trim() || normalizedStatus;
}

export function getSiteVisitRevisionStatusLabel(revision: SiteVisitRevision): string {
  if (revision.decision === "PENDING") {
    return `REVISION REQUESTED BY ${revision.requested_by_name || revision.requested_by_id}`;
  }
  const decision = revision.decision === "ACCEPTED" ? "ACCEPTED" : "REJECTED";
  return `REVISION ${decision} BY ${revision.decided_by_name || revision.decided_by_id || "UNKNOWN USER"}`;
}

export function getSiteVisitRevisionStatusCategory(status: string): string | null {
  const normalizedStatus = status.toUpperCase().trim();
  if (normalizedStatus.startsWith("REVISION REQUESTED BY ")) return "REVISION REQUESTED";
  if (normalizedStatus.startsWith("REVISION ACCEPTED BY ")) return "REVISION ACCEPTED";
  if (normalizedStatus.startsWith("REVISION REJECTED BY ")) return "REVISION REJECTED";
  return null;
}

export function getSiteVisitRevisionPreviousStatus(status: string): string | null {
  const normalizedStatus = status.toUpperCase().trim();
  const previousStatuses: Record<string, string> = {
    CONFIRMED: "PENDING",
    "SITE VISIT FORWARD TO TSM": "PENDING",
    "SITE VISIT FORWARD TO SALES HEAD": "SITE VISIT FORWARD TO TSM",
    "SITE VISIT FORWARD TO ENGINEERING MANAGER": "SITE VISIT FORWARD TO SALES HEAD",
    "SITE VISIT FORWARD TO CO-ENGINEERS": "SITE VISIT FORWARD TO ENGINEERING MANAGER",
    "SITE VISIT WAITING FOR RESULTS OF OTHER CO-ENGINEERS": "SITE VISIT FORWARD TO CO-ENGINEERS",
    "SITE VISIT RESULT FORWARD TO ENGINEERING LEADER": "SITE VISIT FORWARD TO CO-ENGINEERS",
    "SITE VISIT WAITING FOR ENGINEERING LEADER ACKNOWLEDGMENT": "SITE VISIT FORWARD TO CO-ENGINEERS",
    "SITE VISIT RESULT ACKNOWLEDGED BY ENGINEERING LEADER": "SITE VISIT RESULT FORWARD TO ENGINEERING LEADER",
    "SITE VISIT RESULT ACKNOWLEDGED BY ENGINEERING MANAGER": "SITE VISIT RESULT ACKNOWLEDGED BY ENGINEERING LEADER",
    "SITE VISIT RESULT FORWARD TO SALES": "SITE VISIT RESULT ACKNOWLEDGED BY ENGINEERING MANAGER",
  };
  return previousStatuses[normalizedStatus] ?? null;
}

export function shouldResetSiteVisitResultsOnRevision(previousStatus: string): boolean {
  return ["PENDING", "SITE VISIT FORWARD TO ENGINEERING MANAGER", "SITE VISIT FORWARD TO CO-ENGINEERS"]
    .includes(previousStatus.toUpperCase().trim());
}

export function isSiteVisitCancelledStatus(status: string): boolean {
  return status === "CANCELLED" || status === "SITE VISIT CANCELLED";
}

export function isSiteVisitTerminalStatus(status: string): boolean {
  return isSiteVisitCancelledStatus(status) ||
    status === "COMPLETED" ||
    status === "SITE VISIT RESULT FORWARD TO SALES";
}

export function isNewSiteVisitWorkflow(updatedAt: unknown): boolean {
  let timestamp: number;
  if (updatedAt instanceof Date) {
    timestamp = updatedAt.getTime();
  } else if (typeof updatedAt === "string") {
    timestamp = new Date(updatedAt).getTime();
  } else if (updatedAt && typeof updatedAt === "object" && "toDate" in updatedAt && typeof updatedAt.toDate === "function") {
    timestamp = updatedAt.toDate().getTime();
  } else if (updatedAt && typeof updatedAt === "object" && "seconds" in updatedAt && typeof updatedAt.seconds === "number") {
    timestamp = updatedAt.seconds * 1000;
  } else {
    return false;
  }

  return Number.isFinite(timestamp) && timestamp >= SITE_VISIT_WORKFLOW_CUTOVER;
}

export function getNewSiteVisitWorkflowStep(
  status: string,
  hasResult: boolean,
  allResultsSubmitted = false,
): number {
  if (status === "SITE VISIT FORWARD TO ENGINEERING MANAGER") return hasResult && allResultsSubmitted ? 6 : 2;
  if (status === "SITE VISIT FORWARD TO CO-ENGINEERS") return allResultsSubmitted ? 5 : 3;
  if (status === "SITE VISIT WAITING FOR RESULTS OF OTHER CO-ENGINEERS") return allResultsSubmitted ? 5 : 4;
  if (status === "SITE VISIT RESULT FORWARD TO ENGINEERING LEADER") return 5;
  if (status === "SITE VISIT RESULT ACKNOWLEDGED BY ENGINEERING LEADER") return 6;
  if (status === "SITE VISIT RESULT ACKNOWLEDGED BY ENGINEERING MANAGER") return 6;
  if (status === "SITE VISIT RESULT FORWARD TO SALES") return 7;
  return NEW_SITE_VISIT_WORKFLOW_STEPS.findIndex((step) => step === status);
}
