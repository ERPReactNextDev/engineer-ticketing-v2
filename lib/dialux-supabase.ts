import { supabase } from "@/utils/supabase";

type JsonRecord = Record<string, unknown>;

export interface DialuxTimestamp {
  seconds: number;
  toDate(): Date;
  toMillis(): number;
}

export interface DialuxRequest extends JsonRecord {
  id: string;
  uid: string;
  clientName: string;
  projectName: string;
  projectType: string;
  projectTypeOther: string;
  siteAddress: string;
  fixtureDetails: string;
  fixtureDetailsOther: string;
  lightingRequirement: string;
  lightingReq: string;
  mountingHeight: string;
  preferredLux: string;
  otherInstructions: string;
  attachments: string[];
  status: string;
  priority: string;
  processedBy: string;
  createdBy: string;
  submittedBy: string;
  userId: string;
  assessment: JsonRecord & { simulationType?: string };
  costingData: JsonRecord;
  designSubmission: JsonRecord;
  messages: unknown[];
  createdAt: DialuxTimestamp | null;
  updatedAt: DialuxTimestamp | null;
  assessmentCompletedAt: DialuxTimestamp | null;
  acknowledgedAt: DialuxTimestamp | null;
  designStartedAt: DialuxTimestamp | null;
  completedAt: DialuxTimestamp | null;
  salesAcknowledgedAt: DialuxTimestamp | null;
  costingRequestedAt: DialuxTimestamp | null;
  costingSubmittedAt: DialuxTimestamp | null;
  costingApprovedAt: DialuxTimestamp | null;
  closedAt: DialuxTimestamp | null;
  simulationCompletedAt: DialuxTimestamp | null;
}

type DialuxListOptions = {
  createdByIds?: string[];
  columns?: string;
  limit?: number;
};

const TABLE = "dialux_request";
const WORKFLOW_KEY = "__dialuxWorkflow";
const WORKFLOW_FIELDS = [
  "costingData",
  "costingRequestedAt",
  "costingSubmittedAt",
  "costingApprovedAt",
  "closedAt",
  "simulationCompletedAt",
] as const;

const FIELD_MAP: Record<string, string> = {
  clientName: "client_name",
  projectName: "project_name",
  projectType: "project_type",
  projectTypeOther: "project_type_other",
  siteAddress: "site_address",
  fixtureDetails: "fixture_details",
  fixtureDetailsOther: "fixture_details_other",
  lightingRequirement: "lighting_requirement",
  lightingReq: "lighting_requirement",
  mountingHeight: "mounting_height",
  preferredLux: "preferred_lux",
  otherInstructions: "other_instructions",
  attachments: "attachments",
  status: "status",
  priority: "priority",
  processedBy: "processed_by",
  createdBy: "created_by",
  submittedBy: "created_by",
  userId: "created_by",
  createdAt: "created_at",
  updatedAt: "updated_at",
  assessmentCompletedAt: "assessment_completed_at",
  acknowledgedAt: "acknowledged_at",
  designStartedAt: "design_started_at",
  completedAt: "completed_at",
  salesAcknowledgedAt: "sales_acknowledged_at",
  assessment: "assessment",
  designSubmission: "design_submission",
  messages: "messages",
};

export function getDialuxSupabaseClient() {
  return supabase;
}

export async function checkDialuxServicePermission(userId: string): Promise<boolean> {
  const response = await fetch(
    `/api/permissions/check?userId=${encodeURIComponent(userId)}&service=dialux`,
  );
  if (!response.ok) {
    throw new Error(`Unable to verify DIALux permissions (HTTP ${response.status}).`);
  }

  const result: unknown = await response.json();
  if (!isRecord(result)) throw new Error("Invalid DIALux permission response.");
  return result.hasAccess === true && isRecord(result.services) && result.services.dialux === true;
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toTimestamp(value: unknown): DialuxTimestamp | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  const milliseconds = date.getTime();
  if (Number.isNaN(milliseconds)) return null;
  return {
    seconds: Math.floor(milliseconds / 1000),
    toDate: () => new Date(milliseconds),
    toMillis: () => milliseconds,
  };
}

function toIsoTimestamp(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  if (isRecord(value) && typeof value.toDate === "function") {
    const date = (value.toDate as () => Date)();
    return date.toISOString();
  }
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new Error("Invalid Dialux timestamp.");
  return date.toISOString();
}

function parseJsonArray(value: unknown, fieldName: string): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string" || !value.trim()) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error(`Dialux ${fieldName} contains invalid JSON.`);
  }
  if (!Array.isArray(parsed)) throw new Error(`Dialux ${fieldName} must be a JSON array.`);
  return parsed;
}

function parseStringArray(value: unknown, fieldName: string): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  if (typeof value !== "string" || !value.trim()) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error(`Dialux ${fieldName} contains invalid JSON.`);
  }
  if (!Array.isArray(parsed)) throw new Error(`Dialux ${fieldName} must be a JSON array.`);
  return parsed.filter((item): item is string => typeof item === "string");
}

function withoutWorkflowMetadata(value: unknown): JsonRecord {
  const result = isRecord(value) ? { ...value } : {};
  delete result[WORKFLOW_KEY];
  return result;
}

export function parseDialuxChatMessages(value: unknown): unknown[] {
  return parseJsonArray(value, "messages");
}

export function countDialuxUnreadMessages(messages: unknown[], userId: string): number {
  return messages.reduce<number>((total, value) => {
    if (!isRecord(value) || value.senderId === userId) return total;
    const seenBy = Array.isArray(value.seenBy) ? value.seenBy : [];
    return total + (seenBy.includes(userId) ? 0 : 1);
  }, 0);
}

export function getDialuxLastMessageTime(messages: unknown[]): unknown {
  const lastMessage = messages[messages.length - 1];
  if (!isRecord(lastMessage)) return null;
  return lastMessage.timestamp ?? lastMessage.time ?? null;
}

export function getDialuxTimestampMillis(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return value;
  if (typeof value === "string") return Date.parse(value) || 0;
  if (isRecord(value) && typeof value.toMillis === "function") {
    return (value.toMillis as () => number)();
  }
  if (isRecord(value) && typeof value.seconds === "number") return value.seconds * 1000;
  return 0;
}

export function normalizeDialuxRequest(row: JsonRecord): DialuxRequest {
  const rawAssessment = isRecord(row.assessment) ? row.assessment : {};
  const workflow = isRecord(rawAssessment[WORKFLOW_KEY]) ? rawAssessment[WORKFLOW_KEY] : {};
  const id = String(row.id ?? "");
  const createdBy = String(row.created_by ?? "");
  const lightingRequirement = String(row.lighting_requirement ?? "");

  return {
    ...row,
    id,
    uid: id.slice(-6).toUpperCase(),
    clientName: String(row.client_name ?? ""),
    projectName: String(row.project_name ?? ""),
    title: String(row.project_name ?? ""),
    projectType: String(row.project_type ?? ""),
    projectTypeOther: String(row.project_type_other ?? ""),
    siteAddress: String(row.site_address ?? ""),
    fixtureDetails: String(row.fixture_details ?? ""),
    fixtureDetailsOther: String(row.fixture_details_other ?? ""),
    lightingRequirement,
    lightingReq: lightingRequirement,
    mountingHeight: String(row.mounting_height ?? ""),
    preferredLux: String(row.preferred_lux ?? ""),
    otherInstructions: String(row.other_instructions ?? ""),
    attachments: parseStringArray(row.attachments, "attachments"),
    status: String(row.status ?? "PENDING").toUpperCase(),
    priority: String(row.priority ?? "NORMAL").toUpperCase(),
    processedBy: String(row.processed_by ?? ""),
    createdBy,
    submittedBy: createdBy,
    userId: createdBy,
    assessment: withoutWorkflowMetadata(rawAssessment),
    costingData: isRecord(workflow.costingData) ? workflow.costingData : {},
    designSubmission: isRecord(row.design_submission) ? row.design_submission : {},
    messages: parseDialuxChatMessages(row.messages),
    createdAt: toTimestamp(row.created_at),
    updatedAt: toTimestamp(row.updated_at),
    assessmentCompletedAt: toTimestamp(row.assessment_completed_at),
    acknowledgedAt: toTimestamp(row.acknowledged_at),
    designStartedAt: toTimestamp(row.design_started_at),
    completedAt: toTimestamp(row.completed_at),
    salesAcknowledgedAt: toTimestamp(row.sales_acknowledged_at),
    costingRequestedAt: toTimestamp(workflow.costingRequestedAt),
    costingSubmittedAt: toTimestamp(workflow.costingSubmittedAt),
    costingApprovedAt: toTimestamp(workflow.costingApprovedAt),
    closedAt: toTimestamp(workflow.closedAt),
    simulationCompletedAt: toTimestamp(workflow.simulationCompletedAt),
  } as DialuxRequest;
}

function throwSupabaseError(error: { message?: string; code?: string; details?: string; hint?: string }, action: string): never {
  const result = new Error(error.message || `Failed to ${action} Dialux request.`);
  Object.assign(result, { code: error.code, details: error.details, hint: error.hint });
  throw result;
}

export async function listDialuxRequests(options: DialuxListOptions = {}): Promise<DialuxRequest[]> {
  if (options.createdByIds && options.createdByIds.length === 0) return [];

  let request = supabase
    .from(TABLE)
    .select(options.columns ?? "*")
    .order("created_at", { ascending: false });

  if (options.createdByIds) request = request.in("created_by", options.createdByIds);
  if (options.limit) request = request.limit(options.limit);

  const { data, error } = await request;
  if (error) throwSupabaseError(error, "load");
  const rows = data as unknown as JsonRecord[] | null;
  return (rows ?? []).map(normalizeDialuxRequest);
}

export async function getDialuxRequest(id: string): Promise<DialuxRequest | null> {
  const { data, error } = await supabase
    .from(TABLE)
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (error) throwSupabaseError(error, "load");
  return data ? normalizeDialuxRequest(data as JsonRecord) : null;
}

export async function createDialuxRequest(input: {
  clientName: string;
  siteAddress: string;
  projectName: string;
  projectType: string;
  projectTypeOther: string;
  mountingHeight: string;
  fixtureDetails: string;
  fixtureDetailsOther: string;
  lightingRequirement: string;
  preferredLux: string;
  otherInstructions: string;
  attachments: string[];
  createdByReferenceId: string;
}): Promise<DialuxRequest> {
  if (!input.createdByReferenceId.trim()) throw new Error("A user ReferenceID is required to create a Dialux request.");
  const now = new Date().toISOString();
  const row = {
    id: crypto.randomUUID(),
    client_name: input.clientName,
    site_address: input.siteAddress,
    project_name: input.projectName,
    project_type: input.projectType,
    project_type_other: input.projectTypeOther,
    mounting_height: input.mountingHeight,
    fixture_details: input.fixtureDetails,
    fixture_details_other: input.fixtureDetailsOther,
    lighting_requirement: input.lightingRequirement,
    preferred_lux: input.preferredLux,
    other_instructions: input.otherInstructions,
    attachments: input.attachments,
    status: "PENDING",
    priority: "NORMAL",
    created_by: input.createdByReferenceId,
    assessment: {},
    design_submission: {},
    messages: [],
    created_at: now,
    updated_at: now,
  };

  const { data, error } = await supabase
    .from(TABLE)
    .insert(row)
    .select("*")
    .single();

  if (error) throwSupabaseError(error, "create");
  if (!data) throw new Error("Supabase did not return the created Dialux request.");
  return normalizeDialuxRequest(data as JsonRecord);
}

export async function updateDialuxRequest(id: string, updates: JsonRecord): Promise<DialuxRequest> {
  const databaseUpdates: JsonRecord = {};
  let needsAssessmentMerge = Object.prototype.hasOwnProperty.call(updates, "assessment");
  const workflowUpdates: JsonRecord = {};

  for (const [key, value] of Object.entries(updates)) {
    if ((WORKFLOW_FIELDS as readonly string[]).includes(key)) {
      needsAssessmentMerge = true;
      workflowUpdates[key] = key.endsWith("At") ? toIsoTimestamp(value) : value;
      continue;
    }

    const databaseField = FIELD_MAP[key];
    if (!databaseField) throw new Error(`Unsupported Dialux update field: ${key}`);
    const isTimestamp = databaseField.endsWith("_at");
    databaseUpdates[databaseField] = isTimestamp ? toIsoTimestamp(value) : value;
  }

  if (needsAssessmentMerge) {
    const { data: current, error: fetchError } = await supabase
      .from(TABLE)
      .select("assessment")
      .eq("id", id)
      .maybeSingle();
    if (fetchError) throwSupabaseError(fetchError, "load");
    if (!current) throw new Error("Dialux request was not found.");

    const currentAssessment = isRecord(current.assessment) ? current.assessment : {};
    const currentWorkflow = isRecord(currentAssessment[WORKFLOW_KEY])
      ? currentAssessment[WORKFLOW_KEY]
      : {};
    const nextAssessment = Object.prototype.hasOwnProperty.call(updates, "assessment")
      ? withoutWorkflowMetadata(updates.assessment)
      : withoutWorkflowMetadata(currentAssessment);
    const nextWorkflow = { ...currentWorkflow, ...workflowUpdates };

    if (Object.keys(nextWorkflow).length > 0) nextAssessment[WORKFLOW_KEY] = nextWorkflow;
    databaseUpdates.assessment = nextAssessment;
  }

  if (!Object.prototype.hasOwnProperty.call(updates, "updatedAt")) {
    databaseUpdates.updated_at = new Date().toISOString();
  }

  const { data, error } = await supabase
    .from(TABLE)
    .update(databaseUpdates)
    .eq("id", id)
    .select("*")
    .maybeSingle();

  if (error) throwSupabaseError(error, "update");
  if (!data) throw new Error("Dialux request was not found or cannot be updated.");
  return normalizeDialuxRequest(data as JsonRecord);
}

export async function updateDialuxRequestStatuses(ids: string[], status: string): Promise<void> {
  if (ids.length === 0) return;

  const { data, error } = await supabase
    .from(TABLE)
    .update({ status, updated_at: new Date().toISOString() })
    .in("id", ids)
    .select("id");

  if (error) throwSupabaseError(error, "update");
  if (!data || data.length !== ids.length) {
    throw new Error("One or more Dialux requests were not found or cannot be updated.");
  }
}

export async function getDialuxChatMessages(id: string): Promise<unknown[]> {
  const { data, error } = await supabase
    .from(TABLE)
    .select("messages")
    .eq("id", id)
    .maybeSingle();

  if (error) throwSupabaseError(error, "load messages for");
  if (!data) throw new Error("Dialux request was not found.");
  return parseDialuxChatMessages(data.messages);
}

export async function saveDialuxChatMessages(id: string, messages: unknown[]): Promise<void> {
  const { data, error } = await supabase
    .from(TABLE)
    .update({ messages, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id")
    .maybeSingle();

  if (error) throwSupabaseError(error, "save messages for");
  if (!data) throw new Error("Dialux request was not found or cannot be updated.");
}

export function subscribeToDialuxRequests(
  options: DialuxListOptions,
  onRows: (rows: DialuxRequest[]) => void,
  onError: (error: unknown) => void,
): () => void {
  let active = true;
  let fallbackTimer: ReturnType<typeof setInterval> | undefined;

  const refresh = async () => {
    try {
      const rows = await listDialuxRequests(options);
      if (active) onRows(rows);
    } catch (error) {
      if (active) onError(error);
    }
  };

  const startFallbackPolling = () => {
    if (fallbackTimer) return;
    fallbackTimer = setInterval(() => void refresh(), 15000);
  };
  const stopFallbackPolling = () => {
    if (!fallbackTimer) return;
    clearInterval(fallbackTimer);
    fallbackTimer = undefined;
  };

  void refresh();
  startFallbackPolling();
  const channel = supabase
    .channel(`dialux-requests-${Math.random().toString(36).slice(2)}`)
    .on("postgres_changes", { event: "*", schema: "public", table: TABLE }, () => void refresh())
    .subscribe();

  return () => {
    active = false;
    stopFallbackPolling();
    void supabase.removeChannel(channel);
  };
}

export function subscribeToDialuxRequest(
  id: string,
  onRequest: (request: DialuxRequest | null) => void,
  onError: (error: unknown) => void,
): () => void {
  let active = true;
  let fallbackTimer: ReturnType<typeof setInterval> | undefined;

  const refresh = async () => {
    try {
      const request = await getDialuxRequest(id);
      if (active) onRequest(request);
    } catch (error) {
      if (active) onError(error);
    }
  };
  const startFallbackPolling = () => {
    if (fallbackTimer) return;
    fallbackTimer = setInterval(() => void refresh(), 15000);
  };
  const stopFallbackPolling = () => {
    if (!fallbackTimer) return;
    clearInterval(fallbackTimer);
    fallbackTimer = undefined;
  };

  void refresh();
  startFallbackPolling();
  const channel = supabase
    .channel(`dialux-request-${id}-${Math.random().toString(36).slice(2)}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: TABLE, filter: `id=eq.${id}` },
      (payload) => {
        if (!active) return;
        if (payload.eventType === "DELETE") onRequest(null);
        else onRequest(normalizeDialuxRequest(payload.new as JsonRecord));
      },
    )
    .subscribe();

  return () => {
    active = false;
    stopFallbackPolling();
    void supabase.removeChannel(channel);
  };
}
