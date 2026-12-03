"use client"

import * as React from "react"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import { AlertCircle, FileText, Loader2, Paperclip, RotateCcw, Send, UserRound, X } from "lucide-react"
import { AppSidebar } from "@/components/app-sidebar"
import ProtectedPageWrapper from "@/components/protected-page-wrapper"
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/page-header"
import { supabase } from "@/utils/supabase"
import { toast } from "sonner"
import { getSiteVisitNoteViewerUrl, type SiteVisitNoteAttachment } from "@/lib/site-visit-notes"
import { CollaborationHub } from "@/components/collaboration-hub"
import { ProductCertificateVersionHistoryDialog } from "@/components/product-certificate-version-history"

type ProductCertificateRequest = Record<string, unknown> & {
    id: string | number
    referenceid?: string | null
    client_name?: string | null
    client_address?: string | null
    client_contacts?: unknown
    certificate_types?: unknown
    remarks?: string | null
    document_header?: string | null
    product_certificate_request_number?: string | null
    status?: string | null
    engineering_remarks?: unknown
    engineering_author?: string | null
    engineering_leader_approved_at?: string | null
    approved_by_engineering_leader?: string | null
    engineering_manager_approved_at?: string | null
    approved_by_engineering_manager?: string | null
    messages?: unknown
    updated_at?: string | null
}

type ClientContact = {
    name?: string
    designation?: string
    email?: string
    number?: string
}

type EngineeringRemark = {
    author_referenceid: string
    author_name: string
    author_role?: string
    text: string
    submitted_at: string
    attachments: SiteVisitNoteAttachment[]
}

type EngineeringUser = {
    id: string
    referenceId: string
    name: string
    department: string
    engiconnectRole: string
    profilePicture: string
}

type EngineeringWorkflowAction =
    | "forward-to-manager"
    | "return-to-engineering"
    | "return-to-leader"
    | "approve"

const ENGINEERING_STATUSES = {
    submitted: "PC FORWARD TO ENGINEERING",
    leaderReview: "PC FORWARD TO ENGINEERING LEADER",
    managerReview: "PC FORWARD TO ENGINEERING MANAGER",
    resultForwardedToSales: "PC RESULT FORWARD TO SALES",
} as const

const ENGINEERING_STAGE_STATUSES = {
    associate: new Set<string>([
        ENGINEERING_STATUSES.submitted,
        "PC APPROVED BY ENGINEERING ASSOCIATE",
    ]),
    leader: new Set<string>([
        ENGINEERING_STATUSES.leaderReview,
        "PC APPROVED BY ENGINEERING LEADER",
    ]),
    manager: new Set<string>([
        ENGINEERING_STATUSES.managerReview,
        "PC APPROVED BY ENGINEERING MANAGER",
    ]),
}

const MAX_PDF_SIZE = 10 * 1024 * 1024

function textValue(value: unknown): string {
    return typeof value === "string" || typeof value === "number" ? String(value).trim() : ""
}

function getErrorDetails(reason: unknown) {
    if (!reason || typeof reason !== "object") {
        return { code: "", message: String(reason) }
    }

    const error = reason as Record<string, unknown>
    return {
        code: textValue(error.code),
        message: textValue(error.message) || "Unknown database error.",
        details: textValue(error.details),
        hint: textValue(error.hint),
    }
}

function parseEngineeringRemarks(value: unknown): EngineeringRemark[] {
    if (!Array.isArray(value)) return []
    return value.flatMap((item): EngineeringRemark[] => {
        if (!item || typeof item !== "object") return []
        const entry = item as Record<string, unknown>
        if (
            typeof entry.author_referenceid !== "string" ||
            typeof entry.author_name !== "string" ||
            typeof entry.text !== "string" ||
            typeof entry.submitted_at !== "string"
        ) return []
        const attachments = Array.isArray(entry.attachments)
            ? entry.attachments.flatMap((attachment): SiteVisitNoteAttachment[] => {
                if (!attachment || typeof attachment !== "object") return []
                const file = attachment as Record<string, unknown>
                if (typeof file.name !== "string" || typeof file.url !== "string") return []
                try {
                    if (new URL(file.url).protocol !== "https:") return []
                } catch {
                    return []
                }
                return [{ name: file.name, url: file.url }]
            })
            : []
        return [{
            author_referenceid: entry.author_referenceid,
            author_name: entry.author_name,
            author_role: typeof entry.author_role === "string" ? entry.author_role : "ENGINEERING ASSOCIATE",
            text: entry.text,
            submitted_at: entry.submitted_at,
            attachments,
        }]
    })
}

function formatCertificateTypes(value: unknown): string {
    if (Array.isArray(value)) {
        return value.filter((item): item is string => typeof item === "string").join(", ") || "—"
    }
    if (!value || typeof value !== "object") return "—"

    const groups = value as { standard?: unknown; others?: unknown }
    const standard = Array.isArray(groups.standard)
        ? groups.standard.filter((item): item is string => typeof item === "string")
        : []
    const others = Array.isArray(groups.others)
        ? groups.others.filter((item): item is string => typeof item === "string")
        : []

    return [
        standard.length ? `Standard: ${standard.join(", ")}` : "",
        others.length ? `Others: ${others.join(", ")}` : "",
    ].filter(Boolean).join("\n") || "—"
}

function DetailField({ label, value, className = "" }: { label: string; value: string; className?: string }) {
    return (
        <div className={`min-w-0 rounded-2xl border border-zinc-200/80 bg-white p-4 ${className}`}>
            <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">{label}</p>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm font-medium leading-relaxed text-slate-800">{value || "—"}</p>
        </div>
    )
}

export default function ProductCertificateRequestDetailPage() {
    const router = useRouter()
    const params = useParams<{ id: string }>()
    const searchParams = useSearchParams()
    const userId = searchParams?.get("userId")
    const requestId = params?.id
    const [request, setRequest] = React.useState<ProductCertificateRequest | null>(null)
    const [salesAssociate, setSalesAssociate] = React.useState("")
    const [currentUser, setCurrentUser] = React.useState<EngineeringUser | null>(null)
    const [engineeringNotes, setEngineeringNotes] = React.useState("")
    const [approvalRemarks, setApprovalRemarks] = React.useState("")
    const [engineeringFiles, setEngineeringFiles] = React.useState<SiteVisitNoteAttachment[]>([])
    const [uploadingFiles, setUploadingFiles] = React.useState(false)
    const [submittingNotes, setSubmittingNotes] = React.useState(false)
    const [loadingCurrentUser, setLoadingCurrentUser] = React.useState(true)
    const [loading, setLoading] = React.useState(true)
    const [error, setError] = React.useState<string | null>(null)
    const [retryKey, setRetryKey] = React.useState(0)

    React.useEffect(() => {
        let active = true
        const loadCurrentUser = async () => {
            const resolvedUserId = userId || localStorage.getItem("userId")
            if (!resolvedUserId) {
                setCurrentUser(null)
                setLoadingCurrentUser(false)
                return
            }

            setLoadingCurrentUser(true)
            const query = supabase
                .from("users")
                .select("id, ReferenceID, Firstname, Lastname, Department, engiconnect_role, profilePicture")
            const userQuery = /^\d+$/.test(resolvedUserId)
                ? query.eq("id", resolvedUserId)
                : query.eq("ReferenceID", resolvedUserId)
            const { data, error: userError } = await userQuery.maybeSingle()
            if (!active) return
            if (userError) {
                console.error("Failed to load current Product Certificate Request reviewer:", userError)
                setCurrentUser(null)
                setLoadingCurrentUser(false)
                return
            }
            if (!data) {
                setCurrentUser(null)
                setLoadingCurrentUser(false)
                return
            }
            setCurrentUser({
                id: textValue(data.id),
                referenceId: textValue(data.ReferenceID),
                name: `${textValue(data.Firstname)} ${textValue(data.Lastname)}`.trim(),
                department: textValue(data.Department),
                engiconnectRole: textValue(data.engiconnect_role),
                profilePicture: textValue(data.profilePicture),
            })
            setLoadingCurrentUser(false)
        }

        void loadCurrentUser()
        return () => {
            active = false
        }
    }, [userId])

    React.useEffect(() => {
        if (!requestId) return
        let active = true

        const fetchRequest = async () => {
            setLoading(true)
            setError(null)
            const { data, error: fetchError } = await supabase
                .from("product_certificate_request")
                .select("*")
                .eq("id", requestId)
                .maybeSingle()

            if (!active) return
            if (fetchError) {
                console.error("Failed to load Product Certificate Request details:", fetchError)
                setError(fetchError.message || "Could not load this Product Certificate Request.")
                setRequest(null)
                setLoading(false)
                return
            }
            if (!data) {
                setError("Product Certificate Request not found.")
                setRequest(null)
                setLoading(false)
                return
            }

            const requestData = data as ProductCertificateRequest
            setRequest(requestData)
            const referenceId = textValue(requestData.referenceid)
            if (referenceId) {
                const { data: user, error: userError } = await supabase
                    .from("users")
                    .select("Firstname, Lastname")
                    .eq("ReferenceID", referenceId)
                    .maybeSingle()

                if (!active) return
                if (userError) {
                    console.error("Failed to resolve Product Certificate Request sales associate:", userError)
                }
                setSalesAssociate(
                    user
                        ? `${textValue(user.Firstname)} ${textValue(user.Lastname)}`.trim()
                        : referenceId
                )
            } else {
                setSalesAssociate("—")
            }
            setLoading(false)
        }

        void fetchRequest()
        return () => {
            active = false
        }
    }, [requestId, retryKey])

    const handleEngineeringFilesChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const input = event.currentTarget
        const files = Array.from(input.files ?? [])
        input.value = ""
        if (!files.length) return

        setUploadingFiles(true)
        try {
            for (const file of files) {
                if (
                    !file.name.toLowerCase().endsWith(".pdf") ||
                    (file.type && file.type !== "application/pdf" && file.type !== "application/octet-stream") ||
                    file.size === 0 ||
                    file.size > MAX_PDF_SIZE
                ) {
                    toast.error(`${file.name}: select a PDF no larger than 10 MB.`)
                    continue
                }

                try {
                    const body = new FormData()
                    body.append("file", file)
                    body.append("uploadType", "product-certificate-engineering")
                    const response = await fetch("/api/site-visit-note-upload", { method: "POST", body })
                    const result: unknown = await response.json()
                    if (!response.ok) {
                        const message = result && typeof result === "object" && "error" in result
                            ? String(result.error)
                            : `Upload failed (${response.status}).`
                        throw new Error(message)
                    }
                    if (!result || typeof result !== "object") {
                        throw new Error("The PDF upload returned an invalid response.")
                    }
                    const uploaded = result as Record<string, unknown>
                    if (
                        typeof uploaded.name !== "string" ||
                        typeof uploaded.url !== "string" ||
                        new URL(uploaded.url).protocol !== "https:"
                    ) {
                        throw new Error("The PDF upload returned an invalid response.")
                    }
                    setEngineeringFiles((current) => [...current, {
                        name: uploaded.name as string,
                        url: uploaded.url as string,
                    }])
                } catch (reason) {
                    console.error(`Failed to upload Product Certificate engineering PDF "${file.name}":`, reason)
                    toast.error(`${file.name}: ${reason instanceof Error ? reason.message : "Upload failed."}`)
                }
            }
        } finally {
            setUploadingFiles(false)
        }
    }

    const submitEngineeringRemark = async () => {
        if (
            !request ||
            !currentUser ||
            !isEngineeringMember ||
            !ENGINEERING_STAGE_STATUSES.associate.has(textValue(request.status).toUpperCase()) ||
            submittingNotes ||
            uploadingFiles
        ) return
        if (!engineeringNotes.trim()) {
            toast.error("Enter engineering remarks before submitting.")
            return
        }

        setSubmittingNotes(true)
        try {
            const submittedAt = new Date().toISOString()
            const newRemark: EngineeringRemark = {
                author_referenceid: currentUser.referenceId,
                author_name: currentUser.name,
                author_role: "ENGINEERING ASSOCIATE",
                text: engineeringNotes.trim(),
                submitted_at: submittedAt,
                attachments: engineeringFiles,
            }
            const existingRemarks = parseEngineeringRemarks(request.engineering_remarks)
            const updatedValues = {
                engineering_remarks: [...existingRemarks, newRemark],
                engineering_author: currentUser.referenceId,
                status: ENGINEERING_STATUSES.leaderReview,
                engineering_leader_approved_at: null,
                approved_by_engineering_leader: null,
                engineering_manager_approved_at: null,
                approved_by_engineering_manager: null,
                updated_at: submittedAt,
            }

            let updateQuery = supabase
                .from("product_certificate_request")
                .update(updatedValues)
                .eq("id", request.id)
                .eq("status", request.status)
            updateQuery = request.updated_at
                ? updateQuery.eq("updated_at", request.updated_at)
                : updateQuery.is("updated_at", null)
            const { data, error: updateError } = await updateQuery
                .select("*")
                .maybeSingle()

            if (updateError) throw updateError
            if (!data) throw new Error("This request changed while you were writing. Refresh it and submit again.")

            setRequest({ ...request, ...data } as ProductCertificateRequest)
            setEngineeringNotes("")
            setEngineeringFiles([])
            toast.success("Engineering remarks submitted to the Engineering Leader.")
        } catch (reason) {
            const details = getErrorDetails(reason)
            console.error("Failed to submit Product Certificate engineering remarks:", details)
            toast.error(
                details.code === "42703" || details.code === "PGRST204"
                    ? "The Product Certificate workflow columns are missing from Supabase. Run the updated Product Certificate SQL migration, then retry."
                    : details.message
            )
        } finally {
            setSubmittingNotes(false)
        }
    }

    const updateEngineeringStatus = async (action: EngineeringWorkflowAction) => {
        if (!request || !currentUser || submittingNotes) return

        const status = textValue(request.status).toUpperCase()
        const isLeaderForward = action === "forward-to-manager" &&
            isEngineeringLeader && ENGINEERING_STAGE_STATUSES.leader.has(status)
        const isLeaderReturn = action === "return-to-engineering" &&
            isEngineeringLeader && ENGINEERING_STAGE_STATUSES.leader.has(status)
        const isManagerReturnToLeader = action === "return-to-leader" &&
            isEngineeringManager && ENGINEERING_STAGE_STATUSES.manager.has(status)
        const isManagerReturnToMember = action === "return-to-engineering" &&
            isEngineeringManager && ENGINEERING_STAGE_STATUSES.manager.has(status)
        const isManagerApproval = action === "approve" &&
            isEngineeringManager && ENGINEERING_STAGE_STATUSES.manager.has(status)

        if (
            !isLeaderForward &&
            !isLeaderReturn &&
            !isManagerReturnToLeader &&
            !isManagerReturnToMember &&
            !isManagerApproval
        ) {
            toast.error("This Product Certificate Request is no longer at your approval stage. Refresh and try again.")
            return
        }
        if (!approvalRemarks.trim()) {
            toast.error("Enter your review remarks before continuing.")
            return
        }

        const now = new Date().toISOString()
        const reviewerRole = isLeaderForward || isLeaderReturn
            ? "ENGINEERING LEADER"
            : "ENGINEERING MANAGER"
        const reviewerRemark: EngineeringRemark = {
            author_referenceid: currentUser.referenceId,
            author_name: currentUser.name,
            author_role: reviewerRole,
            text: approvalRemarks.trim(),
            submitted_at: now,
            attachments: [],
        }
        const updates: Record<string, unknown> = {
            engineering_remarks: [
                ...parseEngineeringRemarks(request.engineering_remarks),
                reviewerRemark,
            ],
            status: isLeaderForward
                ? ENGINEERING_STATUSES.managerReview
                : isLeaderReturn || isManagerReturnToMember
                    ? ENGINEERING_STATUSES.submitted
                    : isManagerReturnToLeader
                        ? ENGINEERING_STATUSES.leaderReview
                        : ENGINEERING_STATUSES.resultForwardedToSales,
            updated_at: now,
        }

        if (isLeaderForward) {
            updates.engineering_leader_approved_at = now
            updates.approved_by_engineering_leader = currentUser.referenceId
            updates.engineering_manager_approved_at = null
            updates.approved_by_engineering_manager = null
        } else if (isManagerApproval) {
            updates.engineering_manager_approved_at = now
            updates.approved_by_engineering_manager = currentUser.referenceId
        } else if (isLeaderReturn || isManagerReturnToMember || isManagerReturnToLeader) {
            updates.engineering_leader_approved_at = null
            updates.approved_by_engineering_leader = null
            updates.engineering_manager_approved_at = null
            updates.approved_by_engineering_manager = null
        }

        setSubmittingNotes(true)
        try {
            let updateQuery = supabase
                .from("product_certificate_request")
                .update(updates)
                .eq("id", request.id)
                .eq("status", request.status)
            updateQuery = request.updated_at
                ? updateQuery.eq("updated_at", request.updated_at)
                : updateQuery.is("updated_at", null)
            const { data, error: updateError } = await updateQuery.select("*").maybeSingle()

            if (updateError) throw updateError
            if (!data) throw new Error("This request changed while you were reviewing it. Refresh and try again.")

            setRequest({ ...request, ...data } as ProductCertificateRequest)
            setApprovalRemarks("")
            const actionMessage = isLeaderForward
                ? "Forwarded to the Engineering Manager."
                : isLeaderReturn || isManagerReturnToMember
                    ? "Returned to Engineering for revision."
                    : isManagerReturnToLeader
                        ? "Returned to the Engineering Leader for revision."
                        : "Product Certificate result forwarded to Sales."
            toast.success(actionMessage)
        } catch (reason) {
            const details = getErrorDetails(reason)
            console.error("Failed to update Product Certificate engineering approval:", details)
            toast.error(
                details.code === "42703" || details.code === "PGRST204"
                    ? "The Product Certificate approval columns are missing from Supabase. Run the updated Product Certificate SQL migration, then retry."
                    : details.message
            )
        } finally {
            setSubmittingNotes(false)
        }
    }

    const isEngineeringUser = Boolean(
        currentUser && (
            currentUser.department.toLowerCase().includes("engineering") ||
            currentUser.engiconnectRole.toUpperCase().includes("ENGINEER")
        )
    )
    const engineeringRole = currentUser?.engiconnectRole.trim().toUpperCase() ?? ""
    const isEngineeringManager = isEngineeringUser && ["MANAGER", "ENGINEERING MANAGER", "E MANAGER"].includes(engineeringRole)
    const isEngineeringLeader = isEngineeringUser && ["LEADER", "ENGINEERING LEADER", "E LEADER"].includes(engineeringRole)
    const isEngineeringMember = isEngineeringUser && ["MEMBER", "ASSOCIATE", "ENGINEERING ASSOCIATE", "E ASSOCIATE"].includes(engineeringRole)
    const requestStatus = textValue(request?.status).toUpperCase()
    const isAssociateStage = ENGINEERING_STAGE_STATUSES.associate.has(requestStatus)
    const isLeaderStage = ENGINEERING_STAGE_STATUSES.leader.has(requestStatus)
    const isManagerStage = ENGINEERING_STAGE_STATUSES.manager.has(requestStatus)
    const contacts = Array.isArray(request?.client_contacts)
        ? request.client_contacts as ClientContact[]
        : []
    const submittedEngineeringFiles = Array.from(new Map(
        parseEngineeringRemarks(request?.engineering_remarks)
            .flatMap((remark) => remark.attachments)
            .map((file) => [file.url, file])
    ).values())
    const engineeringRemarkEntries = parseEngineeringRemarks(request?.engineering_remarks)
    const latestAssociateRemark = [...engineeringRemarkEntries].reverse().find((remark) => remark.author_role === "ENGINEERING ASSOCIATE")
    const latestLeaderRemark = [...engineeringRemarkEntries].reverse().find((remark) => remark.author_role === "ENGINEERING LEADER")
    const latestManagerRemark = [...engineeringRemarkEntries].reverse().find((remark) => remark.author_role === "ENGINEERING MANAGER")

    return (
        <ProtectedPageWrapper>
            <SidebarProvider defaultOpen={false}>
                <AppSidebar userId={userId} />
                <SidebarInset className="m-0 min-h-screen overflow-visible rounded-none border-none bg-[#F8FAFA] pb-24 shadow-none md:pb-10">
                    <PageHeader
                        title="PRODUCT CERTIFICATE REQUEST"
                        version="V1.0"
                        showBackButton
                        trigger={<SidebarTrigger className="mr-2" />}
                    />
                    <main className="mx-auto w-full max-w-[1500px] space-y-4 p-4 md:p-6">
                        {loading ? (
                            <div className="flex items-center justify-center gap-3 rounded-[20px] border border-zinc-200/60 bg-white p-16 text-[10px] font-black uppercase tracking-widest text-zinc-400 shadow-sm">
                                <Loader2 className="size-4 animate-spin text-blue-500" />
                                Loading request details...
                            </div>
                        ) : error ? (
                            <section role="alert" className="rounded-[20px] border border-zinc-200/60 bg-white p-16 text-center shadow-sm">
                                <div className="mx-auto mb-5 flex size-16 items-center justify-center rounded-[22px] bg-rose-50">
                                    <AlertCircle className="size-8 text-rose-500" />
                                </div>
                                <h1 className="text-[13px] font-black uppercase tracking-tight text-zinc-900">Unable to Load Request</h1>
                                <p className="mx-auto mt-2 max-w-lg text-[11px] font-bold leading-relaxed text-rose-600">{error}</p>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="mt-5 h-9 rounded-xl border-zinc-200 px-5 text-[10px] font-bold uppercase tracking-wider text-zinc-600"
                                    onClick={() => setRetryKey((current) => current + 1)}
                                >
                                    <RotateCcw className="mr-2 size-3.5" />
                                    Try again
                                </Button>
                            </section>
                        ) : request ? (
                            <section className="overflow-hidden rounded-[20px] border border-zinc-200/60 bg-white shadow-sm">
                                <header className="flex flex-col gap-3 border-b border-zinc-100 bg-white px-5 py-5 sm:flex-row sm:items-start sm:justify-between md:px-7">
                                    <div className="min-w-0">
                                        <h1 className="break-all text-base font-black uppercase tracking-tight text-zinc-900 md:text-lg">
                                            {textValue(request.product_certificate_request_number) || `Request #${request.id}`}
                                        </h1>
                                        <p className="mt-1 text-[9px] font-bold uppercase tracking-[0.18em] text-zinc-400">
                                            Product Certificate Request Details
                                        </p>
                                    </div>
                                    <span className="w-fit rounded-full border border-teal-100 bg-teal-50 px-3 py-1.5 text-[9px] font-black uppercase tracking-wider text-teal-700">
                                        {textValue(request.status) || "—"}
                                    </span>
                                </header>

                                <div className="flex justify-end border-b border-zinc-100 px-5 py-3 md:px-7">
                                    <ProductCertificateVersionHistoryDialog
                                        requestId={String(request.id)}
                                        requestNumber={textValue(request.product_certificate_request_number) || `Request #${request.id}`}
                                    />
                                </div>

                                <div className="grid items-start gap-4 p-4 md:p-6 lg:grid-cols-[minmax(320px,0.82fr)_minmax(0,1.5fr)]">
                                    <div className="space-y-4">
                                        <section className="space-y-4 rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-sm md:p-5">
                                            <div>
                                                <h2 className="text-[10px] font-black uppercase tracking-widest text-zinc-800">Engineering Confirmation</h2>
                                                <p className="mt-1 text-[10px] font-medium leading-relaxed text-slate-500">
                                                    Add engineering findings and attach one or more PDF files.
                                                </p>
                                            </div>
                                            {loadingCurrentUser ? (
                                                <p className="text-xs text-slate-500">Checking engineer access...</p>
                                            ) : !isEngineeringUser ? (
                                                <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-800">
                                                    Engineering access is required to submit remarks and PDF files.
                                                </p>
                                            ) : isEngineeringMember && isAssociateStage ? (
                                                <>
                                                    <Textarea
                                                        value={engineeringNotes}
                                                        onChange={(event) => setEngineeringNotes(event.target.value)}
                                                        placeholder="Enter engineering findings and remarks..."
                                                        rows={6}
                                                        disabled={submittingNotes || uploadingFiles}
                                                        className="resize-y rounded-xl border-zinc-200 text-sm"
                                                    />
                                                    <div className="space-y-2">
                                                        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-[9px] font-black uppercase tracking-wider text-zinc-700 transition hover:bg-zinc-100 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50">
                                                            {uploadingFiles ? <Loader2 className="size-3.5 animate-spin" /> : <Paperclip className="size-3.5" />}
                                                            {uploadingFiles ? "Uploading PDFs..." : "Attach PDFs"}
                                                            <input
                                                                type="file"
                                                                accept="application/pdf,.pdf"
                                                                multiple
                                                                disabled={uploadingFiles || submittingNotes}
                                                                onChange={(event) => void handleEngineeringFilesChange(event)}
                                                                className="sr-only"
                                                            />
                                                        </label>
                                                        <p className="text-[9px] text-slate-400">PDF only, up to 10 MB per file. Multiple files are allowed.</p>
                                                        {engineeringFiles.length > 0 && (
                                                            <ul className="space-y-1.5">
                                                                {engineeringFiles.map((file, index) => (
                                                                    <li key={`${file.url}-${index}`} className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-2">
                                                                        <span className="flex min-w-0 items-center gap-2 truncate text-[10px] font-medium text-zinc-700">
                                                                            <FileText className="size-3.5 shrink-0 text-blue-500" />
                                                                            <span className="truncate">{file.name}</span>
                                                                        </span>
                                                                        <button
                                                                            type="button"
                                                                            aria-label={`Remove ${file.name}`}
                                                                            onClick={() => setEngineeringFiles((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                                                                            className="shrink-0 rounded p-1 text-zinc-400 hover:bg-white hover:text-rose-600"
                                                                        >
                                                                            <X className="size-3.5" />
                                                                        </button>
                                                                    </li>
                                                                ))}
                                                            </ul>
                                                        )}
                                                    </div>
                                                    <Button
                                                        type="button"
                                                        onClick={() => void submitEngineeringRemark()}
                                                        disabled={!engineeringNotes.trim() || submittingNotes || uploadingFiles || !currentUser?.referenceId}
                                                        className="h-10 w-full rounded-xl bg-zinc-900 text-[10px] font-black uppercase tracking-wider text-white hover:bg-zinc-800"
                                                    >
                                                        {submittingNotes ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-3.5" />}
                                                        <span className="text-center">
                                                            <span className="block">{submittingNotes ? "Submitting..." : "Submit & Forward to Engineering Leader"}</span>
                                                            {!submittingNotes && <span className="mt-0.5 block text-[8px] font-bold tracking-wider text-white/75">PC FORWARD TO ENGINEERING LEADER</span>}
                                                        </span>
                                                    </Button>
                                                </>
                                            ) : isEngineeringLeader && isLeaderStage ? (
                                                <div className="space-y-3">
                                                    <p className="rounded-xl border border-violet-200 bg-violet-50 p-3 text-xs font-medium text-violet-800">
                                                        Review the engineering submission, then approve it for the Engineering Manager or return it for revision.
                                                    </p>
                                                    <Textarea
                                                        value={approvalRemarks}
                                                        onChange={(event) => setApprovalRemarks(event.target.value)}
                                                        placeholder="Enter Engineering Leader remarks..."
                                                        rows={4}
                                                        disabled={submittingNotes}
                                                        className="resize-y rounded-xl border-zinc-200 text-sm"
                                                    />
                                                    <Button
                                                        type="button"
                                                        onClick={() => void updateEngineeringStatus("forward-to-manager")}
                                                        disabled={submittingNotes || !approvalRemarks.trim()}
                                                        className="h-10 w-full rounded-xl bg-zinc-900 text-[10px] font-black uppercase tracking-wider text-white hover:bg-zinc-800"
                                                    >
                                                        {submittingNotes ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-3.5" />}
                                                        <span className="text-center">
                                                            <span className="block">Forward to Engineering Manager</span>
                                                            <span className="mt-0.5 block text-[8px] font-bold tracking-wider text-white/75">PC FORWARD TO ENGINEERING MANAGER</span>
                                                        </span>
                                                    </Button>
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        onClick={() => void updateEngineeringStatus("return-to-engineering")}
                                                        disabled={submittingNotes || !approvalRemarks.trim()}
                                                        className="h-10 w-full rounded-xl border-zinc-200 text-[10px] font-black uppercase tracking-wider"
                                                    >
                                                        <RotateCcw className="mr-2 size-3.5" />
                                                        <span className="text-center">
                                                            <span className="block">Return to Engineering Associate</span>
                                                            <span className="mt-0.5 block text-[8px] font-bold tracking-wider text-zinc-500">PC FORWARD TO ENGINEERING</span>
                                                        </span>
                                                    </Button>
                                                </div>
                                            ) : isEngineeringManager && isManagerStage ? (
                                                <div className="space-y-3">
                                                    <p className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs font-medium text-blue-800">
                                                        Review the Engineering Leader&apos;s submission, then forward the result to Sales or return it for revision.
                                                    </p>
                                                    <Textarea
                                                        value={approvalRemarks}
                                                        onChange={(event) => setApprovalRemarks(event.target.value)}
                                                        placeholder="Enter Engineering Manager remarks..."
                                                        rows={4}
                                                        disabled={submittingNotes}
                                                        className="resize-y rounded-xl border-zinc-200 text-sm"
                                                    />
                                                    <Button
                                                        type="button"
                                                        onClick={() => void updateEngineeringStatus("approve")}
                                                        disabled={submittingNotes || !approvalRemarks.trim()}
                                                        className="h-10 w-full rounded-xl bg-emerald-700 text-[10px] font-black uppercase tracking-wider text-white hover:bg-emerald-800"
                                                    >
                                                        {submittingNotes ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-3.5" />}
                                                        <span className="text-center">
                                                            <span className="block">Approve &amp; Forward Result to Sales</span>
                                                            <span className="mt-0.5 block text-[8px] font-bold tracking-wider text-white/75">PC RESULT FORWARD TO SALES</span>
                                                        </span>
                                                    </Button>
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        onClick={() => void updateEngineeringStatus("return-to-leader")}
                                                        disabled={submittingNotes || !approvalRemarks.trim()}
                                                        className="h-10 w-full rounded-xl border-zinc-200 text-[10px] font-black uppercase tracking-wider"
                                                    >
                                                        <RotateCcw className="mr-2 size-3.5" />
                                                        <span className="text-center">
                                                            <span className="block">Return to Engineering Leader</span>
                                                            <span className="mt-0.5 block text-[8px] font-bold tracking-wider text-zinc-500">PC FORWARD TO ENGINEERING LEADER</span>
                                                        </span>
                                                    </Button>
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        onClick={() => void updateEngineeringStatus("return-to-engineering")}
                                                        disabled={submittingNotes || !approvalRemarks.trim()}
                                                        className="h-10 w-full rounded-xl border-zinc-200 text-[10px] font-black uppercase tracking-wider"
                                                    >
                                                        <RotateCcw className="mr-2 size-3.5" />
                                                        <span className="text-center">
                                                            <span className="block">Return to Engineering Associate</span>
                                                            <span className="mt-0.5 block text-[8px] font-bold tracking-wider text-zinc-500">PC FORWARD TO ENGINEERING</span>
                                                        </span>
                                                    </Button>
                                                </div>
                                            ) : null}
                                            {!loadingCurrentUser &&
                                                isEngineeringUser &&
                                                !(
                                                    (isEngineeringMember && isAssociateStage) ||
                                                    (isEngineeringLeader && isLeaderStage) ||
                                                    (isEngineeringManager && isManagerStage)
                                                ) && (
                                                    <p role="status" className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-xs font-medium text-slate-600">
                                                        {requestStatus === ENGINEERING_STATUSES.resultForwardedToSales
                                                            ? "The Engineering Manager forwarded the result to Sales."
                                                            : `No action is currently assigned to your role. Current status: ${requestStatus || "—"}.`}
                                                    </p>
                                                )}
                                        </section>

                                        {(latestAssociateRemark || latestLeaderRemark || latestManagerRemark) && (
                                            <section className="space-y-3 rounded-2xl border border-violet-200 bg-violet-50/60 p-4 shadow-sm md:p-5">
                                                <h2 className="text-[10px] font-black uppercase tracking-widest text-violet-900">Latest Engineering Review Remarks</h2>
                                                {latestAssociateRemark && (
                                                    <article className="rounded-xl border border-zinc-200 bg-white p-3">
                                                        <p className="text-[9px] font-black uppercase tracking-wider text-zinc-700">Engineering Associate · {latestAssociateRemark.author_name}</p>
                                                        <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed text-zinc-700">{latestAssociateRemark.text}</p>
                                                    </article>
                                                )}
                                                {latestLeaderRemark && (
                                                    <article className="rounded-xl border border-violet-100 bg-white p-3">
                                                        <p className="text-[9px] font-black uppercase tracking-wider text-violet-700">Engineering Leader · {latestLeaderRemark.author_name}</p>
                                                        <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed text-zinc-700">{latestLeaderRemark.text}</p>
                                                    </article>
                                                )}
                                                {latestManagerRemark && (
                                                    <article className="rounded-xl border border-blue-100 bg-white p-3">
                                                        <p className="text-[9px] font-black uppercase tracking-wider text-blue-700">Engineering Manager · {latestManagerRemark.author_name}</p>
                                                        <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed text-zinc-700">{latestManagerRemark.text}</p>
                                                    </article>
                                                )}
                                            </section>
                                        )}

                                        {submittedEngineeringFiles.length > 0 && (
                                            <section className="space-y-3 rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-sm md:p-5">
                                                <h2 className="text-[10px] font-black uppercase tracking-widest text-zinc-800">Submitted Engineering PDFs</h2>
                                                <ul className="space-y-2">
                                                    {submittedEngineeringFiles.map((file) => (
                                                        <li key={file.url} className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3">
                                                            <span className="flex min-w-0 items-center gap-2 truncate text-xs font-medium text-zinc-700">
                                                                <FileText className="size-4 shrink-0 text-blue-600" />
                                                                <span className="truncate">{file.name}</span>
                                                            </span>
                                                            <a
                                                                href={getSiteVisitNoteViewerUrl(file.url)}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-white px-3 text-[9px] font-black uppercase tracking-wider text-blue-700 transition hover:bg-blue-50"
                                                            >
                                                                View PDF
                                                            </a>
                                                        </li>
                                                    ))}
                                                </ul>
                                            </section>
                                        )}

                                    </div>

                                    <div className="space-y-4">
                                        <div className="grid gap-3 sm:grid-cols-2">
                                            <DetailField label="Client Name" value={textValue(request.client_name)} />
                                            <DetailField label="Sales Associate" value={salesAssociate || textValue(request.referenceid)} />
                                            <DetailField label="Document Header" value={textValue(request.document_header)} />
                                            <DetailField label="Client Address" value={textValue(request.client_address)} />
                                            <DetailField label="Certificate Types" value={formatCertificateTypes(request.certificate_types)} />
                                            <DetailField label="Remarks" value={textValue(request.remarks)} className="sm:col-span-2" />
                                        </div>

                                        <section className="space-y-3 rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-sm md:p-5">
                                            <h2 className="text-[10px] font-black uppercase tracking-widest text-slate-400">Client Contacts</h2>
                                            {contacts.length ? (
                                                <div className="grid gap-2 sm:grid-cols-2">
                                                    {contacts.map((contact, index) => (
                                                        <article
                                                            key={`${contact.name || "contact"}-${index}`}
                                                            className="rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-4"
                                                        >
                                                            <div className="flex items-center gap-2">
                                                                <UserRound className="size-3.5 text-zinc-400" />
                                                                <p className="text-xs font-black uppercase tracking-wide text-zinc-800">
                                                                    {contact.name || "Unnamed contact"}
                                                                </p>
                                                            </div>
                                                            <p className="mt-1 text-xs font-medium text-slate-500">{contact.designation || "—"}</p>
                                                            {contact.email && <p className="mt-2 break-all text-xs text-slate-500">{contact.email}</p>}
                                                            {contact.number && <p className="mt-1 text-xs text-slate-500">{contact.number}</p>}
                                                        </article>
                                                    ))}
                                                </div>
                                            ) : (
                                                <p className="text-xs font-medium text-slate-500">No contact details were submitted.</p>
                                            )}
                                        </section>

                                        <div className="flex justify-end">
                                            <Button
                                                type="button"
                                                variant="outline"
                                                className="h-9 rounded-xl border-zinc-200 px-5 text-[10px] font-black uppercase tracking-wider"
                                                onClick={() => router.push(`/request/product-certificate${userId ? `?userId=${encodeURIComponent(userId)}` : ""}`)}
                                            >
                                                Back to Requests
                                            </Button>
                                        </div>
                                    </div>
                                </div>
                            </section>
                        ) : null}
                    </main>
                    {request && currentUser?.id && (
                        <CollaborationHub
                            requestId={String(request.id)}
                            spfNumber={textValue(request.product_certificate_request_number) || String(request.id)}
                            collectionName="product_certificate_request"
                            messages={[]}
                            currentUserId={currentUser.id}
                            userName={currentUser.name || currentUser.referenceId}
                            profilePicture={currentUser.profilePicture}
                            userRole={currentUser.engiconnectRole || currentUser.department}
                            status={textValue(request.status)}
                            title={textValue(request.product_certificate_request_number) || `Request #${request.id}`}
                            userDepartment={currentUser.department}
                        />
                    )}
                </SidebarInset>
            </SidebarProvider>
        </ProtectedPageWrapper>
    )
}
