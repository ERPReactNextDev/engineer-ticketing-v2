"use client";

import { useEffect, useMemo, useState } from "react";
import { History, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { supabase } from "@/utils/supabase";

interface ProductCertificateHistoryRow extends Record<string, unknown> {
  history_id: string;
  version_number: number;
  version_label: string;
  version_created_at: string;
  operation: string;
  version_history: unknown;
}

const HISTORY_SECTIONS = [
  {
    title: "Request details",
    fields: [
      "product_certificate_request_number",
      "status",
      "referenceid",
      "client_name",
      "client_address",
      "client_contacts",
      "document_header",
      "certificate_types",
      "remarks",
      "tsm",
      "manager",
    ],
  },
  {
    title: "Engineering review",
    fields: [
      "engineering_author",
      "engineering_remarks",
      "approved_by_engineering_leader",
      "engineering_leader_approved_at",
      "approved_by_engineering_manager",
      "engineering_manager_approved_at",
    ],
  },
] as const;

const SNAPSHOT_METADATA_FIELDS = new Set([
  "history_id",
  "version_number",
  "version_label",
  "version_created_at",
  "operation",
  "version_history",
  "messages",
]);

const PERSON_REFERENCE_FIELDS = new Set([
  "referenceid",
  "tsm",
  "manager",
  "engineering_author",
  "approved_by_engineering_leader",
  "approved_by_engineering_manager",
]);

function getSnapshot(version: ProductCertificateHistoryRow): Record<string, unknown> {
  const value = version.version_history;
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const snapshot = value as Record<string, unknown>;
    if (Object.keys(snapshot).length > 0) return snapshot;
  }

  const snapshot = Object.fromEntries(
    Object.entries(version).filter(([field]) => !SNAPSHOT_METADATA_FIELDS.has(field))
  );
  return snapshot;
}

function formatTimestamp(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function resolvePerson(value: unknown, userNames: Record<string, string>): string {
  const referenceId = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
  return referenceId ? userNames[referenceId.toUpperCase()] || referenceId : "—";
}

function resolveNestedReferences(value: unknown, userNames: Record<string, string>): unknown {
  if (Array.isArray(value)) return value.map((item) => resolveNestedReferences(item, userNames));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([field, item]) => [
      field,
      PERSON_REFERENCE_FIELDS.has(field.toLowerCase()) || field.toLowerCase().endsWith("_referenceid")
        ? resolvePerson(item, userNames)
        : resolveNestedReferences(item, userNames),
    ])
  );
}

function formatValue(value: unknown, userNames: Record<string, string>): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "object") return JSON.stringify(resolveNestedReferences(value, userNames), null, 2);
  return String(value);
}

function getPersonReferences(versions: ProductCertificateHistoryRow[]): string[] {
  const references = new Set<string>();
  const addReference = (value: unknown) => {
    if (typeof value === "string" || typeof value === "number") {
      const referenceId = String(value).trim();
      if (referenceId) references.add(referenceId);
    }
  };

  for (const version of versions) {
    const snapshot = getSnapshot(version);
    for (const field of PERSON_REFERENCE_FIELDS) addReference(snapshot[field]);
    const remarks = snapshot.engineering_remarks;
    if (!Array.isArray(remarks)) continue;
    for (const remark of remarks) {
      if (remark && typeof remark === "object" && !Array.isArray(remark)) {
        addReference((remark as Record<string, unknown>).author_referenceid);
      }
    }
  }
  return [...references];
}

function stringValues(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.trim() !== "")
    : [];
}

function recordText(record: Record<string, unknown>, field: string): string {
  const value = record[field];
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

function SnapshotValue({
  field,
  value,
  userNames,
}: {
  field: string;
  value: unknown;
  userNames: Record<string, string>;
}) {
  if (PERSON_REFERENCE_FIELDS.has(field)) {
    return <span>{resolvePerson(value, userNames)}</span>;
  }

  if (field === "certificate_types") {
    const groups = Array.isArray(value)
      ? [{ label: "Standard certificate types", values: stringValues(value) }]
      : value && typeof value === "object" && !Array.isArray(value)
        ? [
            { label: "Standard certificate types", values: stringValues((value as Record<string, unknown>).standard) },
            { label: "Other certificate types", values: stringValues((value as Record<string, unknown>).others) },
          ]
        : [];
    const populatedGroups = groups.filter((group) => group.values.length > 0);

    return populatedGroups.length ? (
      <div className="space-y-2">
        {populatedGroups.map((group) => (
          <div key={group.label}>
            <p className="mb-1 text-[9px] font-bold uppercase tracking-wide text-slate-400">{group.label}</p>
            <div className="flex flex-wrap gap-1.5">
              {group.values.map((item) => (
                <span key={item} className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-700">
                  {item}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    ) : <span>—</span>;
  }

  if (field === "client_contacts" && Array.isArray(value)) {
    const contacts = value.filter(
      (item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item)
    );
    return contacts.length ? (
      <div className="space-y-2">
        {contacts.map((contact, index) => {
          const name = recordText(contact, "name");
          const designation = recordText(contact, "designation");
          const email = recordText(contact, "email");
          const number = recordText(contact, "number");
          return (
            <div key={`${name}-${index}`} className="rounded-md border border-slate-200 bg-slate-50 p-2">
              <p className="text-[11px] font-semibold text-slate-800">{name || `Contact ${index + 1}`}</p>
              {designation && <p className="mt-0.5 text-[10px] text-slate-500">{designation}</p>}
              {email && <p className="mt-1 break-all text-[10px] text-slate-600">{email}</p>}
              {number && <p className="mt-0.5 text-[10px] text-slate-600">{number}</p>}
            </div>
          );
        })}
      </div>
    ) : <span>—</span>;
  }

  return <span>{formatValue(value, userNames)}</span>;
}

function changedFieldCount(
  version: ProductCertificateHistoryRow,
  previousVersion: ProductCertificateHistoryRow | undefined,
): number {
  if (!previousVersion) return 0;
  const current = getSnapshot(version);
  const previous = getSnapshot(previousVersion);
  return HISTORY_SECTIONS.flatMap((section) => section.fields).filter((field) =>
    JSON.stringify(current[field] ?? null) !== JSON.stringify(previous[field] ?? null)
  ).length;
}

export function ProductCertificateVersionHistoryDialog({
  requestId,
  requestNumber,
}: {
  requestId: string;
  requestNumber: string;
}) {
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState<ProductCertificateHistoryRow[]>([]);
  const [userNames, setUserNames] = useState<Record<string, string>>({});
  const [selectedVersionId, setSelectedVersionId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    let active = true;

    const loadHistory = async () => {
      setLoading(true);
      setError("");
      try {
        const { data, error: queryError } = await supabase
          .from("product_certificate_request_history")
          .select("history_id, version_number, version_label, version_created_at, operation, version_history")
          .eq("id", requestId)
          .order("version_number", { ascending: false });
        if (queryError) throw queryError;

        const rows = (data ?? []) as ProductCertificateHistoryRow[];
        const references = getPersonReferences(rows);
        const names: Record<string, string> = {};
        if (references.length > 0) {
          const { data: users, error: usersError } = await supabase
            .from("users")
            .select("ReferenceID, Firstname, Lastname")
            .in("ReferenceID", references);
          if (usersError) throw usersError;
          for (const user of users ?? []) {
            const referenceId = typeof user.ReferenceID === "string" ? user.ReferenceID.trim() : "";
            const name = [user.Firstname, user.Lastname]
              .filter((part): part is string => typeof part === "string" && part.trim() !== "")
              .join(" ")
              .trim();
            if (referenceId && name) names[referenceId.toUpperCase()] = name;
          }
        }
        if (active) {
          setVersions(rows);
          setUserNames(names);
          setSelectedVersionId(rows[0]?.history_id ?? "");
        }
      } catch (reason) {
        console.error("Failed to load Product Certificate Request version history:", reason);
        if (active) {
          setVersions([]);
          setUserNames({});
          setSelectedVersionId("");
          setError(reason instanceof Error ? reason.message : "Unable to load version history.");
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadHistory();
    return () => {
      active = false;
    };
  }, [open, requestId]);

  const selectedIndex = versions.findIndex((version) => version.history_id === selectedVersionId);
  const selectedVersion = selectedIndex >= 0 ? versions[selectedIndex] : null;
  const previousVersion = selectedIndex >= 0 ? versions[selectedIndex + 1] : undefined;
  const selectedSnapshot = selectedVersion ? getSnapshot(selectedVersion) : null;
  const previousSnapshot = previousVersion ? getSnapshot(previousVersion) : null;
  const changedFields = useMemo(() => {
    const changed = new Set<string>();
    if (!selectedSnapshot || !previousSnapshot) return changed;
    for (const section of HISTORY_SECTIONS) {
      for (const field of section.fields) {
        if (JSON.stringify(selectedSnapshot[field] ?? null) !== JSON.stringify(previousSnapshot[field] ?? null)) {
          changed.add(field);
        }
      }
    }
    return changed;
  }, [selectedSnapshot, previousSnapshot]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className="h-9 border-slate-300 text-xs font-bold">
          <History className="mr-2 size-4" /> Version History
        </Button>
      </DialogTrigger>
      <DialogContent className="z-[110] flex h-[88vh] w-[96vw] max-w-[96vw] flex-col gap-0 overflow-hidden rounded-xl border-0 p-0 sm:max-w-[96vw] xl:max-w-[1400px]">
        <DialogHeader className="shrink-0 bg-slate-950 p-5 pr-12 text-white">
          <DialogTitle className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-white">
            <History className="size-4 text-emerald-400" /> Product Certificate Version History
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-400">
            {requestNumber} · {versions.length} {versions.length === 1 ? "version" : "versions"}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="grid min-h-56 flex-1 place-items-center text-sm text-slate-500">
            <span className="inline-flex items-center gap-2">
              <LoaderCircle className="size-4 animate-spin" /> Loading versions...
            </span>
          </div>
        ) : error ? (
          <p role="alert" className="m-5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
        ) : versions.length === 0 ? (
          <div className="grid min-h-56 flex-1 place-items-center px-5 text-center text-sm text-slate-500">
            No version history is available for this request yet.
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 overflow-hidden md:grid-cols-[260px_minmax(0,1fr)]">
            <nav aria-label="Product Certificate versions" className="max-h-48 space-y-2 overflow-y-auto border-b bg-slate-50/60 p-3 md:max-h-none md:border-b-0 md:border-r">
              {versions.map((version, index) => {
                const isSelected = version.history_id === selectedVersionId;
                const changes = changedFieldCount(version, versions[index + 1]);
                return (
                  <button
                    key={version.history_id}
                    type="button"
                    onClick={() => setSelectedVersionId(version.history_id)}
                    aria-current={isSelected ? "true" : undefined}
                    className={`w-full rounded-lg border p-3 text-left ${isSelected ? "border-blue-300 bg-blue-50" : "border-slate-200 bg-white hover:bg-slate-50"}`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-slate-900">
                        {version.version_label || `Version ${version.version_number}`}
                      </span>
                      {index === 0 && <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-800">Latest</span>}
                    </span>
                    <span className="mt-1 block text-[10px] text-slate-500">{formatTimestamp(version.version_created_at)}</span>
                    <span className="mt-1 flex justify-between text-[10px] text-slate-400">
                      <span className="capitalize">{String(version.operation || "").toLowerCase()}</span>
                      {changes > 0 && (
                        <span className="font-semibold text-amber-700">{changes} {changes === 1 ? "change" : "changes"}</span>
                      )}
                    </span>
                  </button>
                );
              })}
            </nav>

            <section aria-label="Selected Product Certificate snapshot" className="min-h-0 overflow-y-auto p-4 md:p-6">
              {selectedVersion && selectedSnapshot && (
                <>
                  <div className="mb-4">
                    <h3 className="text-base font-extrabold text-slate-900">
                      {selectedVersion.version_label || `Version ${selectedVersion.version_number}`}
                    </h3>
                    <p className="mt-1 text-xs text-slate-500">
                      Saved {formatTimestamp(selectedVersion.version_created_at)}
                      {selectedVersion.operation && <span className="capitalize"> · {String(selectedVersion.operation).toLowerCase()}</span>}
                    </p>
                    <p className="mt-1 text-[10px] text-slate-400">
                      {previousVersion
                        ? `Fields changed from ${previousVersion.version_label} are highlighted.`
                        : "This is the first saved version."}
                    </p>
                  </div>

                  {HISTORY_SECTIONS.map((section) => {
                    const fields = section.fields.filter((field) =>
                      Object.prototype.hasOwnProperty.call(selectedSnapshot, field)
                      || Boolean(previousSnapshot && Object.prototype.hasOwnProperty.call(previousSnapshot, field))
                    );
                    if (fields.length === 0) return null;
                    return (
                      <section key={section.title} className="mb-6">
                        <h4 className="mb-3 border-b pb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">{section.title}</h4>
                        <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                          {fields.map((field) => (
                            <div
                              key={field}
                              className={`min-w-0 rounded-lg border p-3 ${changedFields.has(field) ? "border-amber-300 bg-amber-50" : "border-slate-200 bg-white"}`}
                            >
                              <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                                {field.replace(/_/g, " ")}
                              </dt>
                              <dd className="mt-1 max-h-56 overflow-auto whitespace-pre-wrap break-words text-xs text-slate-800">
                                <SnapshotValue field={field} value={selectedSnapshot[field]} userNames={userNames} />
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </section>
                    );
                  })}
                </>
              )}
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
