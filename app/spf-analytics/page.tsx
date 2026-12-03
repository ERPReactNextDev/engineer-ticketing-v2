"use client";

import React, { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { AppSidebar } from "@/components/app-sidebar";
import ProtectedPageWrapper from "@/components/protected-page-wrapper";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/utils/supabase";
import { conxStorage } from "@/utils/storage-helper";
import {
  Search,
  RefreshCw,
  Clock,
  FileText,
  DollarSign,
  Download,
  X,
  Trophy,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ChevronDown,
} from "lucide-react";
import * as XLSX from "xlsx";

type UserNamesResponse = {
  users?: Record<string, { firstName?: string; lastName?: string }>;
};

/* ─────────────────────────────────────────────────────────────── */
/* TYPES                                                           */
/* ─────────────────────────────────────────────────────────────── */
type SPFCreation = {
  id: number;
  referenceid?: string;
  tsm?: string;
  spf_number?: string;
  status?: string;
  product_offer_qty?: string;
  date_created?: string;
  date_updated?: string;
  supplier_brand?: string;
  final_selling_cost?: string;
  item_code?: string;
  item_added_author?: string;
  spf_creation_start_time?: string;
  spf_creation_end_time?: string;
  customer_name?: string;
  request_date_created?: string;
  [key: string]: unknown;
};

type ItemLine = { code: string; qty: number | null; srp: number | null };

const ROW_SEP = "|ROW|";
const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];
const DEFAULT_PAGE_SIZE = 25;
const COLLAPSED_ITEMS = 3; // item lines shown before "show more"

/* ─────────────────────────────────────────────────────────────── */
/* HELPERS                                                         */
/* ─────────────────────────────────────────────────────────────── */

// 2885m 5s  ->  1d 0h   (human friendly)
function formatMs(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function durationMs(start?: string, end?: string): number | null {
  if (!start) return null;
  const s = new Date(start).getTime();
  if (isNaN(s)) return null;
  const eRaw = end ? new Date(end).getTime() : Date.now();
  const e = isNaN(eRaw) ? Date.now() : eRaw;
  return Math.max(0, e - s);
}

function formatDuration(start?: string, end?: string): string {
  const ms = durationMs(start, end);
  return ms === null ? "-" : formatMs(ms);
}

// green < 1h, amber < 24h, red otherwise
function durationTone(start?: string, end?: string): string {
  const ms = durationMs(start, end);
  if (ms === null) return "bg-gray-100 text-gray-500";
  if (ms < 3600_000) return "bg-emerald-50 text-emerald-700 ring-emerald-200";
  if (ms < 86_400_000) return "bg-amber-50 text-amber-700 ring-amber-200";
  return "bg-red-50 text-red-700 ring-red-200";
}

function parseLooseNumber(value: string | undefined): number | null {
  const raw = (value ?? "").trim();
  if (!raw || raw === "-") return null;
  const normalized = raw.replace(/[^\d.-]/g, "");
  if (!normalized) return null;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

function splitByRowGroupItem(value: string | undefined): string[][][] {
  if (!value) return [];
  return value.split(ROW_SEP).map((rowStr) =>
    rowStr.split("|").map((groupStr) => groupStr.split(",").map((v) => v.trim())),
  );
}

function computeTotalSrp(rec: SPFCreation): number | null {
  const sellingRows = splitByRowGroupItem(rec.final_selling_cost);
  const qtyRows = splitByRowGroupItem(rec.product_offer_qty);

  const rowCount = Math.max(sellingRows.length, qtyRows.length);
  let total = 0;
  let hasAny = false;

  for (let i = 0; i < rowCount; i++) {
    const srpGroups = sellingRows[i] ?? [];
    const qtyGroups = qtyRows[i] ?? [];
    const groupCount = Math.max(srpGroups.length, qtyGroups.length);

    for (let g = 0; g < groupCount; g++) {
      const srpCells = srpGroups[g] ?? [];
      const qtyCells = qtyGroups[g] ?? [];

      const cellCount = Math.max(srpCells.length, qtyCells.length);
      for (let j = 0; j < cellCount; j++) {
        const srp = parseLooseNumber(srpCells[j]);
        const qty = parseLooseNumber(qtyCells[j]);
        if (srp === null || qty === null) continue;
        total += srp * qty;
        hasAny = true;
      }
    }
  }

  return hasAny ? Math.round(total * 100) / 100 : null;
}

// Used by the Excel export (unchanged behaviour)
function formatPairedByItemCode(
  valueRaw: string | undefined,
  itemCodeRaw: string | undefined,
  formatCell: (raw: string) => string,
): string[] {
  const valueRows = splitByRowGroupItem(valueRaw);
  if (valueRows.length === 0) return [];
  const codeRows = splitByRowGroupItem(itemCodeRaw);
  const rowCount = Math.max(valueRows.length, codeRows.length);
  const allItems: string[] = [];

  for (let r = 0; r < rowCount; r++) {
    const vGroups = valueRows[r] ?? [];
    const cGroups = codeRows[r] ?? [];
    const groupCount = Math.max(vGroups.length, cGroups.length);

    for (let g = 0; g < groupCount; g++) {
      const vCellsRaw = (vGroups[g] ?? []).map((v) => v.trim());
      const cCellsRaw = (cGroups[g] ?? []).map((v) => v.trim());

      const cellCount = Math.max(vCellsRaw.length, cCellsRaw.length);
      if (cellCount === 0) continue;

      const vCells =
        vCellsRaw.length === 1 && cellCount > 1
          ? Array.from({ length: cellCount }, () => vCellsRaw[0])
          : vCellsRaw;
      const cCells =
        cCellsRaw.length === 1 && cellCount > 1
          ? Array.from({ length: cellCount }, () => cCellsRaw[0])
          : cCellsRaw;

      for (let i = 0; i < cellCount; i++) {
        const formattedValue = formatCell((vCells[i] ?? "").trim());
        const code = (cCells[i] ?? "").trim();
        allItems.push(code && code !== "-" ? `${formattedValue} (${code})` : formattedValue);
      }
    }
  }

  return allItems;
}

// One line per item: code + qty + unit SRP (merged so the UI can show them side by side)
function buildItemLines(rec: SPFCreation): ItemLine[] {
  const qtyRows = splitByRowGroupItem(rec.product_offer_qty);
  const srpRows = splitByRowGroupItem(rec.final_selling_cost);
  const codeRows = splitByRowGroupItem(rec.item_code);
  const rowCount = Math.max(qtyRows.length, srpRows.length, codeRows.length);
  const lines: ItemLine[] = [];

  const spread = (cells: string[], n: number) =>
    cells.length === 1 && n > 1 ? Array.from({ length: n }, () => cells[0]) : cells;

  for (let r = 0; r < rowCount; r++) {
    const q = qtyRows[r] ?? [];
    const s = srpRows[r] ?? [];
    const c = codeRows[r] ?? [];
    const groupCount = Math.max(q.length, s.length, c.length);

    for (let g = 0; g < groupCount; g++) {
      const n = Math.max((q[g] ?? []).length, (s[g] ?? []).length, (c[g] ?? []).length);
      if (n === 0) continue;
      const qc = spread(q[g] ?? [], n);
      const sc = spread(s[g] ?? [], n);
      const cc = spread(c[g] ?? [], n);
      for (let i = 0; i < n; i++) {
        const code = (cc[i] ?? "").trim();
        lines.push({
          code: code && code !== "-" ? code : "-",
          qty: parseLooseNumber(qc[i]),
          srp: parseLooseNumber(sc[i]),
        });
      }
    }
  }
  return lines;
}

// 1 … 4 5 [6] 7 8 … 20
function getPageNumbers(current: number, total: number): (number | "…")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages: (number | "…")[] = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push("…");
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < total - 1) pages.push("…");
  pages.push(total);
  return pages;
}

/* ─────────────────────────────────────────────────────────────── */
/* SUMMARY CARD                                                    */
/* ─────────────────────────────────────────────────────────────── */
type SummaryCardProps = {
  label: string;
  value: string;
  hint?: string;
  icon: React.ReactNode;
  accent: string;
  loading?: boolean;
  cardClass: string;
  className?: string;
  big?: boolean;
};

const SummaryCard = ({ label, value, hint, icon, accent, loading, cardClass, className = "", big }: SummaryCardProps) => (
  <div className={`bg-white p-4 flex flex-col justify-between gap-3 ${cardClass} ${className}`}>
    <div className="flex items-center justify-between gap-2">
      <span className="text-sm text-gray-600 font-medium">{label}</span>
      <span className={`h-9 w-9 rounded-lg flex items-center justify-center ${accent}`}>{icon}</span>
    </div>
    <div>
      {loading ? (
        <div className="h-8 w-32 rounded bg-gray-200 animate-pulse" />
      ) : (
        <div
          className={`font-bold text-gray-900 tabular-nums leading-none truncate ${
            big ? "text-3xl md:text-4xl" : "text-2xl"
          }`}
          title={value}
        >
          {value}
        </div>
      )}
      {hint && <div className="mt-1.5 text-xs text-gray-500 truncate">{hint}</div>}
    </div>
  </div>
);

/* ─────────────────────────────────────────────────────────────── */
/* ITEMS LIST (collapsible, one compact table per SPF)             */
/* ─────────────────────────────────────────────────────────────── */
type ItemsListProps = {
  lines: ItemLine[];
  expanded: boolean;
  onToggle: () => void;
  peso: (n: number | null) => string;
};

const ItemsList = ({ lines, expanded, onToggle, peso }: ItemsListProps) => {
  if (lines.length === 0) return <span className="text-gray-400">-</span>;

  const shown = expanded ? lines : lines.slice(0, COLLAPSED_ITEMS);
  const hidden = lines.length - COLLAPSED_ITEMS;

  return (
    <div className="min-w-[360px] rounded-lg border border-gray-200 overflow-hidden bg-white">
      <div className="grid grid-cols-[minmax(0,1.6fr)_56px_minmax(0,1fr)_minmax(0,1fr)] gap-x-3 px-3 py-1.5 bg-gray-50 text-[11px] font-medium text-gray-500 border-b">
        <span>Item code</span>
        <span className="text-right">Qty</span>
        <span className="text-right">Unit SRP</span>
        <span className="text-right">Subtotal</span>
      </div>
      <ul className="divide-y divide-gray-100 max-h-[280px] overflow-y-auto">
        {shown.map((l, i) => (
          <li
            key={i}
            className="grid grid-cols-[minmax(0,1.6fr)_56px_minmax(0,1fr)_minmax(0,1fr)] gap-x-3 px-3 py-1.5 text-xs font-mono tabular-nums items-center"
          >
            <span className="truncate text-gray-800" title={l.code}>
              {l.code}
            </span>
            <span className="text-right">{l.qty ?? "-"}</span>
            <span className="text-right text-gray-600">{peso(l.srp)}</span>
            <span className="text-right font-semibold text-gray-900">
              {l.qty !== null && l.srp !== null ? peso(l.qty * l.srp) : "-"}
            </span>
          </li>
        ))}
      </ul>
      {lines.length > COLLAPSED_ITEMS && (
        <button
          type="button"
          onClick={onToggle}
          className="w-full flex items-center justify-center gap-1 py-1.5 text-xs font-medium text-blue-600 hover:bg-blue-50 border-t transition-colors"
          aria-expanded={expanded}
        >
          {expanded ? "Show less" : `Show ${hidden} more item${hidden !== 1 ? "s" : ""}`}
          <ChevronDown className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-180" : ""}`} />
        </button>
      )}
    </div>
  );
};

/* ─────────────────────────────────────────────────────────────── */
/* PAGINATION BAR                                                  */
/* ─────────────────────────────────────────────────────────────── */
type PaginationBarProps = {
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPage: (p: number) => void;
  onPageSize: (n: number) => void;
};

const PaginationBar = ({ page, totalPages, totalItems, pageSize, onPage, onPageSize }: PaginationBarProps) => {
  const from = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, totalItems);
  const iconBtn =
    "h-8 w-8 p-0 disabled:opacity-40";

  return (
    <div className="shrink-0 border-t bg-white px-3 md:px-6 py-2.5 flex flex-col md:flex-row items-center justify-between gap-2 md:gap-4 shadow-[0_-4px_12px_-8px_rgba(0,0,0,0.15)]">
      {/* range text */}
      <div className="text-sm text-gray-600 order-2 md:order-1">
        Showing <b className="text-gray-900 tabular-nums">{from}–{to}</b> of{" "}
        <b className="text-gray-900 tabular-nums">{totalItems}</b>
      </div>

      {/* page controls */}
      <nav className="flex items-center gap-1 order-1 md:order-2" aria-label="Pagination">
        <Button size="sm" variant="outline" className={iconBtn} disabled={page <= 1} onClick={() => onPage(1)} aria-label="First page">
          <ChevronsLeft className="h-4 w-4" />
        </Button>
        <Button size="sm" variant="outline" className={iconBtn} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
          <ChevronLeft className="h-4 w-4" />
        </Button>

        {/* numbered pages: desktop */}
        <div className="hidden sm:flex items-center gap-1">
          {getPageNumbers(page, totalPages).map((p, i) =>
            p === "…" ? (
              <span key={`dots-${i}`} className="w-8 text-center text-gray-400 select-none">
                …
              </span>
            ) : (
              <Button
                key={p}
                size="sm"
                variant={p === page ? "default" : "outline"}
                className="h-8 min-w-8 px-2 text-xs tabular-nums"
                onClick={() => onPage(p)}
                aria-current={p === page ? "page" : undefined}
              >
                {p}
              </Button>
            ),
          )}
        </div>

        {/* compact label: mobile */}
        <span className="sm:hidden px-3 text-sm tabular-nums text-gray-700">
          Page <b>{page}</b> of {totalPages}
        </span>

        <Button size="sm" variant="outline" className={iconBtn} disabled={page >= totalPages} onClick={() => onPage(page + 1)} aria-label="Next page">
          <ChevronRight className="h-4 w-4" />
        </Button>
        <Button size="sm" variant="outline" className={iconBtn} disabled={page >= totalPages} onClick={() => onPage(totalPages)} aria-label="Last page">
          <ChevronsRight className="h-4 w-4" />
        </Button>
      </nav>

      {/* page size */}
      <label className="hidden md:flex items-center gap-2 text-sm text-gray-600 order-3">
        Rows per page
        <select
          value={pageSize}
          onChange={(e) => onPageSize(Number(e.target.value))}
          className="h-8 px-2 rounded-md border text-sm bg-white"
        >
          {PAGE_SIZE_OPTIONS.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
};

/* ─────────────────────────────────────────────────────────────── */
/* MAIN PAGE                                                       */
/* ─────────────────────────────────────────────────────────────── */
function SPFAnalyticsContent() {
  const searchParams = useSearchParams();
  const userId =
    searchParams?.get("userId") ||
    searchParams?.get("id") ||
    conxStorage.getItem("userId");
  const userQuery = userId ? `?userId=${encodeURIComponent(userId)}` : "";
  const quotationHref = `/spf-analytics/quotations${userQuery}`;

  /* ── State ── */
  const [records, setRecords] = useState<SPFCreation[]>([]);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [loadingPage, setLoadingPage] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);

  const [userMap, setUserMap] = useState<Record<string, { Firstname: string; Lastname: string }>>({});

  /* ── Search / pagination ── */
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());

  /* ── Filter / sort ── */
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<"date_updated" | "date_created" | "alphabetical">("date_updated");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");

  const toggleExpanded = (id: number) =>
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  /* ─────────────────────── */
  /* Fetch user names */
  /* ─────────────────────── */
  const fetchUserNames = useCallback(async (referenceIds: string[]) => {
    if (referenceIds.length === 0) return;

    try {
      const uniqueIds = Array.from(new Set(referenceIds.filter(Boolean)));
      const response = await fetch("/api/get-users-by-ids", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userIds: uniqueIds }),
      });
      if (!response.ok) throw new Error(`User lookup failed: ${response.status}`);

      const payload: UserNamesResponse = await response.json();
      const newUserMap: Record<string, { Firstname: string; Lastname: string }> = {};
      Object.entries(payload.users ?? {}).forEach(([id, user]) => {
        newUserMap[id] = {
          Firstname: user.firstName || "",
          Lastname: user.lastName || "",
        };
      });
      setUserMap(newUserMap);
    } catch (err) {
      console.error("Error fetching user names:", err);
    }
  }, []);

  /* ─────────────────────── */
  /* Fetch records           */
  /* ─────────────────────── */
  const fetchRecords = useCallback(async () => {
    try {
      setFetchError(null);
      setLoadingPage(true);

      const { data, error } = await supabase
        .from("spf_creation")
        .select("*")
        .eq("status", "Approved By Procurement")
        .order("date_updated", { ascending: false });

      if (error) throw error;

      let mergedData = data || [];
      if (mergedData.length > 0) {
        const spfNumbers = mergedData.map((r) => r.spf_number).filter(Boolean);
        const { data: requestData, error: requestError } = await supabase
          .from("spf_request")
          .select("spf_number, customer_name, date_created")
          .in("spf_number", spfNumbers);

        if (!requestError && requestData) {
          const requestMap = new Map(
            requestData.map((r) => [r.spf_number, { customer_name: r.customer_name, date_created: r.date_created }]),
          );
          mergedData = mergedData.map((r) => {
            const req = requestMap.get(r.spf_number);
            return {
              ...r,
              customer_name: req?.customer_name || "-",
              request_date_created: req?.date_created || r.date_created,
            };
          });
        }
      }

      setRecords(mergedData);

      if (mergedData.length > 0) {
        const referenceIds = mergedData.map((r) => r.item_added_author || r.tsm).filter(Boolean);
        await fetchUserNames(referenceIds);
      }
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : "Failed to fetch SPF creation records");
    } finally {
      setLoadingPage(false);
    }
  }, [fetchUserNames]);

  useEffect(() => {
    fetchRecords();

    const channel = supabase
      .channel("spf-creation-analytics")
      .on("postgres_changes", { event: "*", schema: "public", table: "spf_creation" }, () => {
        fetchRecords();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchRecords]);

  /* ─────────────────────── */
  /* Summary stats           */
  /* ─────────────────────── */
  const stats = useMemo(() => {
    const total = records.length;

    const withDuration = records.filter((r) => r.spf_creation_start_time && r.spf_creation_end_time);
    let avgDurationMs = 0;
    if (withDuration.length) {
      const totalMs = withDuration.reduce((acc, r) => {
        const s = new Date(r.spf_creation_start_time!).getTime();
        const e = new Date(r.spf_creation_end_time!).getTime();
        return acc + Math.max(0, e - s);
      }, 0);
      avgDurationMs = totalMs / withDuration.length;
    }
    const avgDurationStr = withDuration.length === 0 ? "-" : formatMs(avgDurationMs);

    const totalSrp = records.reduce((acc, r) => acc + (computeTotalSrp(r) ?? 0), 0);

    return { total, avgDurationStr, withDuration: withDuration.length, totalSrp };
  }, [records]);

  /* ─────────────────────── */
  /* Filtered + paged        */
  /* ─────────────────────── */
  const filteredRecords = useMemo(() => {
    const term = searchTerm.toLowerCase().trim();

    let filtered = records.filter(
      (r) =>
        !term ||
        (r.spf_number || "").toLowerCase().includes(term) ||
        (r.customer_name || "").toLowerCase().includes(term) ||
        (r.supplier_brand || "").toLowerCase().includes(term) ||
        (r.item_code || "").toLowerCase().includes(term),
    );

    if (statusFilter) {
      filtered = filtered.filter((r) => (r.status || "").toLowerCase() === statusFilter.toLowerCase());
    }

    filtered = [...filtered].sort((a, b) => {
      let comparison = 0;
      if (sortBy === "alphabetical") {
        comparison = (a.spf_number || "").localeCompare(b.spf_number || "");
      } else if (sortBy === "date_created") {
        const dA = a.request_date_created ? new Date(a.request_date_created).getTime() : 0;
        const dB = b.request_date_created ? new Date(b.request_date_created).getTime() : 0;
        comparison = dA - dB;
      } else {
        const dA = a.date_updated
          ? new Date(a.date_updated).getTime()
          : a.date_created
          ? new Date(a.date_created).getTime()
          : 0;
        const dB = b.date_updated
          ? new Date(b.date_updated).getTime()
          : b.date_created
          ? new Date(b.date_created).getTime()
          : 0;
        comparison = dA - dB;
      }
      return sortOrder === "asc" ? comparison : -comparison;
    });

    return filtered;
  }, [records, searchTerm, statusFilter, sortBy, sortOrder]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / pageSize));

  const visibleRecords = useMemo(
    () => filteredRecords.slice((page - 1) * pageSize, page * pageSize),
    [filteredRecords, page, pageSize],
  );

  const goToPage = useCallback(
    (p: number) => {
      setPage(Math.min(Math.max(1, p), totalPages));
      scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    },
    [totalPages],
  );

  // filters / sort / page size changed -> back to page 1
  useEffect(() => {
    setPage(1);
    scrollRef.current?.scrollTo({ top: 0 });
  }, [searchTerm, statusFilter, sortBy, sortOrder, pageSize]);

  // realtime refresh shrank the list -> don't stay on a page that no longer exists
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  // keyboard: ← / → change page (ignored while typing)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.key === "ArrowLeft") goToPage(page - 1);
      if (e.key === "ArrowRight") goToPage(page + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goToPage, page]);

  // Top authors by SRP (follows the active filters)
  const pesoCompact = (n: number) =>
    `₱${new Intl.NumberFormat("en-PH", { notation: "compact", maximumFractionDigits: 2 }).format(n)}`;

  const topAuthors = useMemo(() => {
    const byAuthor = new Map<string, { value: number; count: number }>();
    filteredRecords.forEach((r) => {
      const refId = r.item_added_author || r.tsm || "";
      const u = userMap[refId];
      const name = (u && u.Firstname && u.Lastname ? `${u.Firstname} ${u.Lastname}` : refId || "Unassigned")
        .trim()
        .toUpperCase();
      const cur = byAuthor.get(name) || { value: 0, count: 0 };
      cur.value += computeTotalSrp(r) ?? 0;
      cur.count += 1;
      byAuthor.set(name, cur);
    });
    return [...byAuthor.entries()]
      .map(([name, v]) => ({ name, ...v }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 5);
  }, [filteredRecords, userMap]);
  const maxAuthorValue = topAuthors[0]?.value || 1;

  const uniqueStatuses = useMemo(() => {
    const set = new Set<string>();
    records.forEach((r) => {
      if (r.status) set.add(r.status);
    });
    return Array.from(set).sort();
  }, [records]);

  /* ─────────────────────── */
  /* Formatters              */
  /* ─────────────────────── */
  const fmt = (iso?: string) => {
    if (!iso) return "-";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "-";
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Manila",
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(d);
  };

  const fmtDateOnly = (iso?: string) => {
    if (!iso) return "-";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "-";
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Manila",
      year: "numeric",
      month: "short",
      day: "2-digit",
    }).format(d);
  };

  const fmtTimeOnly = (iso?: string) => {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Manila",
      hour: "2-digit",
      minute: "2-digit",
    }).format(d);
  };

  const clearFilters = () => {
    setSearchTerm("");
    setStatusFilter(null);
    setSortBy("date_updated");
    setSortOrder("desc");
  };

  const srpFmt = useMemo(
    () => new Intl.NumberFormat("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    [],
  );

  const peso = useCallback((n: number | null) => (n === null ? "-" : `₱${srpFmt.format(n)}`), [srpFmt]);

  const formatTextCell = (raw: string): string => {
    const t = raw.trim();
    return t ? t : "-";
  };

  const formatPesoCell = (raw: string): string => {
    const n = parseLooseNumber(raw);
    return n === null ? "-" : `₱ ${srpFmt.format(n)}`;
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await fetchRecords();
    setIsRefreshing(false);
  };

  const authorLabel = (rec: SPFCreation) => {
    const refId = rec.item_added_author || rec.tsm;
    if (!refId) return "-";
    const user = userMap[refId];
    if (user && user.Firstname && user.Lastname) return `${user.Firstname} ${user.Lastname}`;
    return refId;
  };

  const cardClass = "rounded-xl border border-gray-200 shadow-sm";

  const handleDownloadExcel = () => {
    const exportData = filteredRecords.map((rec) => {
      const totalSrp = computeTotalSrp(rec);
      const qtyDisplay = formatPairedByItemCode(rec.product_offer_qty, rec.item_code, formatTextCell);
      const sellingCostDisplay = formatPairedByItemCode(rec.final_selling_cost, rec.item_code, formatPesoCell);
      const duration = formatDuration(rec.spf_creation_start_time, rec.spf_creation_end_time);

      return {
        "SPF Number": rec.spf_number || "-",
        "Customer Name": rec.customer_name || "-",
        Author: authorLabel(rec),
        "Date Created": fmt(rec.request_date_created),
        "Date Updated": fmt(rec.date_updated),
        Duration: duration,
        "Product Offer Qty": qtyDisplay.join("; "),
        "Final Selling Cost": sellingCostDisplay.join("; "),
        "Total SRP": totalSrp === null ? "-" : `₱ ${srpFmt.format(totalSrp)}`,
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(exportData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "SPF Analytics");
    const excelBuffer = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
    const blob = new Blob([excelBuffer], { type: "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "SPF_Creation_Analytics.xlsx";
    link.click();
    URL.revokeObjectURL(url);
  };

  /* ════════════════════════════════════════════════════════════ */
  /* RENDER                                                       */
  /* ════════════════════════════════════════════════════════════ */
  const hasAnyFilter = Boolean(searchTerm || statusFilter);
  // skeleton only on first load; background/realtime refreshes keep the table steady
  const showSkeleton = loadingPage && records.length === 0;

  const searchBar = (
    <div className="relative w-full md:w-80">
      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
      <Input
        value={searchTerm}
        onChange={(e) => setSearchTerm(e.target.value)}
        placeholder="Search SPF, customer, or brand..."
        className="pl-8 pr-8 h-9"
      />
      {searchTerm && (
        <button
          type="button"
          onClick={() => setSearchTerm("")}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
          aria-label="Clear search"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );

  const statusBadge = (s?: string) => (
    <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200 whitespace-nowrap">
      {s || "-"}
    </span>
  );

  const durationBadge = (rec: SPFCreation) => (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-mono font-medium ring-1 ring-inset whitespace-nowrap ${durationTone(
        rec.spf_creation_start_time,
        rec.spf_creation_end_time,
      )}`}
      title={
        rec.spf_creation_start_time
          ? `${Math.round((durationMs(rec.spf_creation_start_time, rec.spf_creation_end_time) ?? 0) / 60000)} minutes`
          : undefined
      }
    >
      <Clock className="h-3 w-3" />
      {formatDuration(rec.spf_creation_start_time, rec.spf_creation_end_time)}
    </span>
  );

  return (
    <ProtectedPageWrapper>
      <SidebarProvider defaultOpen={false}>
        <AppSidebar userId={userId} />
        <SidebarInset className="h-dvh min-h-0 overflow-hidden">
          <div className="h-dvh flex flex-col overflow-hidden">
            {/* ── DESKTOP HEADER ── */}
            <div className="hidden md:flex flex-col gap-3 px-6 pt-6 pb-3 shrink-0 bg-white border-b">
              <div className="flex items-center gap-3">
                <SidebarTrigger />
                <nav aria-label="SPF analytics tabs" className="flex items-center gap-2">
                  <span aria-current="page" className="rounded-md bg-gray-900 px-3 py-1.5 text-xs font-semibold text-white">
                    SPF Creation
                  </span>
                  <Link href={quotationHref} className="rounded-md border px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50">
                    SPF-DSI Quotations
                  </Link>
                </nav>
              </div>
              <div className="flex items-center justify-between gap-3">
                <h1 className="text-2xl font-semibold shrink-0">SPF Creation Analytics</h1>
                <div className="flex items-center gap-2 flex-wrap justify-end">
                  {searchBar}
                  <Button size="sm" variant="outline" disabled={isRefreshing} onClick={handleRefresh}>
                    <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isRefreshing ? "animate-spin" : ""}`} />
                    Refresh
                  </Button>
                  <Button size="sm" variant="outline" onClick={handleDownloadExcel}>
                    <Download className="h-3.5 w-3.5 mr-1.5" />
                    Download Excel
                  </Button>
                </div>
              </div>

              {/* Status filter row */}
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs text-gray-500 font-medium">Status:</span>
                <Button
                  size="sm"
                  variant={statusFilter === null ? "default" : "outline"}
                  onClick={() => setStatusFilter(null)}
                  className="text-xs h-8"
                >
                  All
                </Button>
                {uniqueStatuses.map((s) => (
                  <Button
                    key={s}
                    size="sm"
                    variant={statusFilter === s ? "default" : "outline"}
                    onClick={() => setStatusFilter(s)}
                    className="text-xs h-8"
                  >
                    {s}
                  </Button>
                ))}
                {hasAnyFilter && (
                  <Button size="sm" variant="outline" onClick={clearFilters} className="text-xs h-8 px-2.5">
                    <X className="h-4 w-4 mr-1" />
                    Clear Filters
                  </Button>
                )}
                <div className="w-px h-6 bg-gray-300 mx-2" />
                <span className="text-xs text-gray-500 font-medium">Sort by:</span>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as "date_updated" | "date_created" | "alphabetical")}
                  className="h-8 px-2 rounded-md border text-sm bg-white"
                >
                  <option value="date_updated">Date Updated</option>
                  <option value="date_created">Date Created</option>
                  <option value="alphabetical">Alphabetical</option>
                </select>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setSortOrder(sortOrder === "asc" ? "desc" : "asc")}
                  className="text-xs h-8 px-2"
                >
                  {sortOrder === "asc" ? "↑ Asc" : "↓ Desc"}
                </Button>
              </div>
            </div>

            {/* ── MOBILE HEADER ── */}
            <div className="md:hidden shrink-0 bg-white border-b border-gray-100 px-4 pt-5 pb-3">
              <div className="flex items-center justify-between">
                <h1 className="text-lg font-bold text-gray-900">SPF Analytics</h1>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={handleDownloadExcel} aria-label="Download Excel">
                    <Download className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="sm" variant="outline" disabled={isRefreshing} onClick={handleRefresh} aria-label="Refresh">
                    <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
                  </Button>
                </div>
              </div>
              <div className="mt-3 space-y-2">
                <nav aria-label="SPF analytics tabs" className="flex items-center gap-2">
                  <span aria-current="page" className="rounded-md bg-gray-900 px-3 py-1.5 text-xs font-semibold text-white">
                    SPF Creation
                  </span>
                  <Link href={quotationHref} className="rounded-md border px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50">
                    SPF-DSI Quotations
                  </Link>
                </nav>
                {searchBar}
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs text-gray-500 font-medium shrink-0">Status:</span>
                  <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 scrollbar-hide">
                    <Button
                      size="sm"
                      variant={statusFilter === null ? "default" : "outline"}
                      onClick={() => setStatusFilter(null)}
                      className="text-xs h-8 px-3 shrink-0 whitespace-nowrap"
                    >
                      All
                    </Button>
                    {uniqueStatuses.map((s) => (
                      <Button
                        key={s}
                        size="sm"
                        variant={statusFilter === s ? "default" : "outline"}
                        onClick={() => setStatusFilter(s)}
                        className="text-xs h-8 px-3 shrink-0 whitespace-nowrap"
                      >
                        {s}
                      </Button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-gray-500 font-medium">Sort:</span>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as "date_updated" | "date_created" | "alphabetical")}
                    className="h-7 px-2 rounded-md border text-xs bg-white"
                  >
                    <option value="date_updated">Date Updated</option>
                    <option value="date_created">Date Created</option>
                    <option value="alphabetical">Alphabetical</option>
                  </select>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setSortOrder(sortOrder === "asc" ? "desc" : "asc")}
                    className="text-xs h-7 px-2"
                  >
                    {sortOrder === "asc" ? "↑" : "↓"}
                  </Button>
                  {hasAnyFilter && (
                    <Button variant="ghost" onClick={clearFilters} className="text-xs h-7 px-2 ml-auto">
                      Clear
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {/* ── SCROLL AREA: KPIs + table ── */}
            <div ref={scrollRef} className="relative flex-1 min-h-0 overflow-y-auto overflow-x-auto bg-gray-50/60">
              {/* KPI DASHBOARD */}
              <section className="px-3 md:px-6 pt-4 pb-3">
                <div className="grid grid-cols-2 lg:grid-cols-12 gap-3">
                  <SummaryCard
                    big
                    label="Total SRP"
                    value={`₱${srpFmt.format(stats.totalSrp)}`}
                    hint={`${filteredRecords.length} of ${stats.total} records shown`}
                    icon={<DollarSign className="h-5 w-5 text-emerald-700" />}
                    accent="bg-emerald-100"
                    loading={showSkeleton}
                    cardClass={cardClass}
                    className="col-span-2 lg:col-span-4"
                  />
                  <SummaryCard
                    label="Total Records"
                    value={stats.total.toLocaleString("en-PH")}
                    hint={`${stats.withDuration} timed records`}
                    icon={<FileText className="h-5 w-5 text-purple-700" />}
                    accent="bg-purple-100"
                    loading={showSkeleton}
                    cardClass={cardClass}
                    className="lg:col-span-2"
                  />
                  <SummaryCard
                    label="Avg Creation Time"
                    value={stats.avgDurationStr}
                    hint="Average SPF creation duration"
                    icon={<Clock className="h-5 w-5 text-sky-700" />}
                    accent="bg-sky-100"
                    loading={showSkeleton}
                    cardClass={cardClass}
                    className="lg:col-span-2"
                  />

                  {/* Top authors leaderboard */}
                  <div className={`col-span-2 lg:col-span-4 bg-white p-4 ${cardClass}`}>
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-sm text-gray-600 font-medium">Top authors by SRP</span>
                      <span className="h-9 w-9 rounded-lg flex items-center justify-center bg-amber-100">
                        <Trophy className="h-5 w-5 text-amber-700" />
                      </span>
                    </div>
                    {showSkeleton ? (
                      <div className="space-y-2">
                        {[0, 1, 2].map((i) => (
                          <div key={i} className="h-5 rounded bg-gray-200 animate-pulse" />
                        ))}
                      </div>
                    ) : topAuthors.length === 0 ? (
                      <div className="text-xs text-gray-400">No data yet.</div>
                    ) : (
                      <ul className="space-y-2">
                        {topAuthors.map((a, i) => (
                          <li key={a.name}>
                            <div className="flex items-baseline justify-between gap-2 text-xs">
                              <span className="truncate font-semibold text-gray-800">
                                {i === 0 ? "🏆 " : ""}
                                {a.name}
                              </span>
                              <span className="shrink-0 tabular-nums text-gray-600">
                                {pesoCompact(a.value)}
                                <span className="text-gray-400"> · {a.count}</span>
                              </span>
                            </div>
                            <div className="mt-1 h-1.5 rounded-full bg-gray-100 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${i === 0 ? "bg-amber-500" : "bg-amber-300"}`}
                                style={{ width: `${Math.max(4, (a.value / maxAuthorValue) * 100)}%` }}
                              />
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </section>

              {/* ── DESKTOP TABLE ── */}
              <div className="hidden md:block px-6 pb-6">
                <div className="rounded-xl border border-gray-200 bg-white shadow-sm overflow-x-auto">
                  <table className="w-full text-sm border-separate border-spacing-0">
                    <thead className="sticky top-0 z-30">
                      <tr>
                        {[
                          { h: "SPF Number", cls: "" },
                          { h: "Customer", cls: "" },
                          { h: "Author", cls: "" },
                          { h: "Created", cls: "" },
                          { h: "Updated", cls: "" },
                          { h: "Duration", cls: "" },
                          { h: "Items", cls: "" },
                          { h: "Total SRP", cls: "text-right" },
                        ].map(({ h, cls }, i) => (
                          <th
                            key={h}
                            className={`px-4 py-3 text-left text-xs font-semibold text-gray-700 bg-blue-50 border-b border-blue-100 whitespace-nowrap ${cls} ${
                              i === 0 ? "sticky left-0 z-40" : ""
                            }`}
                          >
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {showSkeleton ? (
                        Array.from({ length: 6 }).map((_, i) => (
                          <tr key={i}>
                            {Array.from({ length: 8 }).map((__, j) => (
                              <td key={j} className="px-4 py-4 border-b border-gray-100">
                                <div className="h-4 rounded bg-gray-200 animate-pulse" />
                              </td>
                            ))}
                          </tr>
                        ))
                      ) : fetchError && records.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="text-center py-12 text-red-500">
                            {fetchError}
                          </td>
                        </tr>
                      ) : filteredRecords.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="text-center py-14 text-gray-500">
                            <div className="font-medium text-gray-700">No SPF records match.</div>
                            {hasAnyFilter && (
                              <button
                                type="button"
                                onClick={clearFilters}
                                className="mt-1 text-sm text-blue-600 hover:underline"
                              >
                                Clear filters
                              </button>
                            )}
                          </td>
                        </tr>
                      ) : (
                        visibleRecords.map((rec) => {
                          const totalSrp = computeTotalSrp(rec);
                          const lines = buildItemLines(rec);
                          return (
                            <tr key={rec.id} className="group align-top hover:bg-blue-50/40 transition-colors">
                              <td className="px-4 py-3 font-semibold uppercase whitespace-nowrap sticky left-0 z-20 bg-white group-hover:bg-blue-50 border-b border-gray-100">
                                {rec.spf_number || "-"}
                                <div className="mt-1">{statusBadge(rec.status)}</div>
                              </td>
                              <td className="px-4 py-3 uppercase text-[13px] leading-snug max-w-[220px] border-b border-gray-100">
                                {rec.customer_name || "-"}
                              </td>
                              <td className="px-4 py-3 text-xs capitalize min-w-[110px] border-b border-gray-100">
                                {authorLabel(rec)}
                              </td>
                              <td className="px-4 py-3 text-xs whitespace-nowrap border-b border-gray-100">
                                <div className="text-gray-700">{fmtDateOnly(rec.request_date_created)}</div>
                                <div className="text-gray-400">{fmtTimeOnly(rec.request_date_created)}</div>
                              </td>
                              <td className="px-4 py-3 text-xs whitespace-nowrap border-b border-gray-100">
                                <div className="text-gray-700">{fmtDateOnly(rec.date_updated)}</div>
                                <div className="text-gray-400">{fmtTimeOnly(rec.date_updated)}</div>
                              </td>
                              <td className="px-4 py-3 border-b border-gray-100">{durationBadge(rec)}</td>
                              <td className="px-4 py-3 border-b border-gray-100">
                                <ItemsList
                                  lines={lines}
                                  expanded={expandedIds.has(rec.id)}
                                  onToggle={() => toggleExpanded(rec.id)}
                                  peso={peso}
                                />
                              </td>
                              <td className="px-4 py-3 text-right font-mono font-bold whitespace-nowrap tabular-nums border-b border-gray-100">
                                {totalSrp === null ? "-" : `₱${srpFmt.format(totalSrp)}`}
                                <div className="text-[11px] font-normal text-gray-400">
                                  {lines.length} item{lines.length !== 1 ? "s" : ""}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* ── MOBILE CARD LIST ── */}
              <div className="md:hidden px-3 pb-4 space-y-3">
                {showSkeleton ? (
                  Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="h-40 rounded-xl bg-gray-200 animate-pulse" />
                  ))
                ) : fetchError && records.length === 0 ? (
                  <div className="text-center py-16 text-red-500">{fetchError}</div>
                ) : filteredRecords.length === 0 ? (
                  <div className="text-center py-16 text-gray-500">No SPF records match.</div>
                ) : (
                  visibleRecords.map((rec) => {
                    const totalSrp = computeTotalSrp(rec);
                    const lines = buildItemLines(rec);
                    return (
                      <div key={rec.id} className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
                        <div className="flex justify-between items-start gap-2">
                          <div className="min-w-0">
                            <div className="font-bold text-sm uppercase">{rec.spf_number || "-"}</div>
                            <div className="text-xs text-gray-500 mt-0.5 uppercase truncate">
                              {rec.customer_name || "-"}
                            </div>
                          </div>
                          {statusBadge(rec.status)}
                        </div>

                        <div className="mt-3 flex items-end justify-between">
                          <div>
                            <div className="text-[11px] text-gray-500">Total SRP</div>
                            <div className="text-xl font-bold tabular-nums">
                              {totalSrp === null ? "-" : `₱${srpFmt.format(totalSrp)}`}
                            </div>
                          </div>
                          {durationBadge(rec)}
                        </div>

                        <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                          <div>
                            <dt className="text-gray-500">Author</dt>
                            <dd className="capitalize">{authorLabel(rec)}</dd>
                          </div>
                          <div>
                            <dt className="text-gray-500">Updated</dt>
                            <dd>{fmt(rec.date_updated)}</dd>
                          </div>
                          <div className="col-span-2">
                            <dt className="text-gray-500">Created</dt>
                            <dd>{fmt(rec.request_date_created)}</dd>
                          </div>
                        </dl>

                        <div className="mt-3 overflow-x-auto">
                          <ItemsList
                            lines={lines}
                            expanded={expandedIds.has(rec.id)}
                            onToggle={() => toggleExpanded(rec.id)}
                            peso={peso}
                          />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* ── PAGINATION (always visible at the bottom) ── */}
            {filteredRecords.length > 0 && (
              <PaginationBar
                page={page}
                totalPages={totalPages}
                totalItems={filteredRecords.length}
                pageSize={pageSize}
                onPage={goToPage}
                onPageSize={setPageSize}
              />
            )}
          </div>
        </SidebarInset>
      </SidebarProvider>
    </ProtectedPageWrapper>
  );
}

export default function SPFAnalyticsPage() {
  return (
    <React.Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading SPF Analytics...</div>}>
      <SPFAnalyticsContent />
    </React.Suspense>
  );
}