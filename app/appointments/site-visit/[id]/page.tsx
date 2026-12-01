"use client"
//test
import * as React from "react"
import { useParams, useRouter } from "next/navigation"
import {
    ShieldCheck, MapPin, User, FileText,
    Loader2, Activity, ShieldAlert,
    Terminal, ChevronLeft, Fingerprint, MessageSquare, Eye,
    Wrench, Paperclip, Clock,
    Cpu, History, ExternalLink,
    Calendar, CheckCircle2, AlertCircle, ArrowRight,
    PauseCircle,
    Lock,
    Radio,
    Download,
    Copy,
    Building2,
    ClipboardList,
    Timer,
    Info,
    XCircle,
    X
} from "lucide-react"

import {
    getAppointmentSupabaseClient,
    normalizeAppointment,
    markSiteVisitStatusViewed,
    getSiteVisitProtocols,
    getSiteVisitPicOptions,
    resolveSiteVisitPicNames,
    SITE_VISIT_PROTOCOL_LABELS,
    splitSiteVisitPicValues,
    type SiteVisitPicOption,
    type SiteVisitUser,
} from "@/lib/appointment-supabase"
import { toast } from "sonner"
import { cn } from "@/lib/utils"

import { Button } from "@/components/ui/button"
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { PageHeader } from "@/components/page-header"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog"
import { Calendar as DateCalendar } from "@/components/ui/calendar"
import type { DateRange } from "react-day-picker"

import { SidebarProvider, SidebarTrigger, SidebarInset } from "@/components/ui/sidebar"

import { AppSidebar } from "@/components/app-sidebar"
import { CollaborationHub } from "@/components/collaboration-hub"
import { SiteVisitVersionHistoryDialog } from "@/components/site-visit-version-history"
import { SiteVisitNotesDisplay } from "@/components/site-visit-notes-display"
import { SiteVisitResultAttachmentLinks } from "@/components/site-visit-result-attachment-links"
import {
    getNewSiteVisitWorkflowStep,
    getSiteVisitRevisionDecisionRole,
    getSiteVisitRevisionPreviousStatus,
    getSiteVisitRevisionStatusLabel,
    getSiteVisitWorkflowStatus,
    isSiteVisitCancelledStatus,
    isSiteVisitTerminalStatus,
    isNewSiteVisitWorkflow,
    NEW_SITE_VISIT_WORKFLOW_STEPS,
    parseSiteVisitRevision,
    shouldResetSiteVisitResultsOnRevision,
    type SiteVisitRevision,
    type SiteVisitRevisionDecision,
} from "@/lib/site-visit-workflow"
import {
    appendSiteVisitEngineerResult,
    getSiteVisitResultProgress,
    hasSiteVisitResultFrom,
} from "@/lib/site-visit-results"
import {
    getSiteVisitNoteViewerUrl,
    type SiteVisitNoteAttachment,
} from "@/lib/site-visit-notes"

function isTimestampLike(value: unknown): value is { toDate: () => Date } {
    return typeof value === "object" && value !== null && "toDate" in value && typeof value.toDate === "function"
}

function parseCalendarDate(value: unknown): Date | undefined {
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value

    let date: Date
    if (typeof value === "string" && value) {
        date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value)
    } else if (isTimestampLike(value)) {
        date = value.toDate()
    } else {
        return undefined
    }

    return Number.isNaN(date.getTime()) ? undefined : date
}

function localDateValue(date: Date): string {
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, "0")
    const day = String(date.getDate()).padStart(2, "0")
    return `${year}-${month}-${day}`
}

function serializeSiteVisitRevisionFilter(value: unknown): string | null {
    if (value == null) return null

    const serialized = JSON.stringify(value)
    if (serialized === undefined) {
        throw new Error("The Site Visit revision could not be serialized for update validation.")
    }
    return serialized
}

function getAppointmentDates(value: unknown): string[] {
    let dates = value
    if (typeof dates === "string") {
        try {
            dates = JSON.parse(dates)
        } catch {
            return []
        }
    }
    if (!Array.isArray(dates)) return []
    return Array.from(new Set(
        dates.filter((date): date is string =>
            typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)
        )
    )).sort()
}

function expandCalendarRange(range: DateRange | undefined): string[] {
    if (!range?.from) return []

    const firstDate = new Date(`${localDateValue(range.from)}T00:00:00.000Z`)
    const lastDate = new Date(`${localDateValue(range.to || range.from)}T00:00:00.000Z`)
    const dates: string[] = []
    const currentDate = new Date(firstDate)
    while (currentDate <= lastDate) {
        dates.push(currentDate.toISOString().slice(0, 10))
        currentDate.setUTCDate(currentDate.getUTCDate() + 1)
    }
    return dates
}

function formatDateSelection(dates: string[], formatter: (date: string) => string): string {
    const orderedDates = Array.from(new Set(dates))
        .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))
        .sort()
    if (orderedDates.length === 0) return "UNSCHEDULED"

    const groups: Array<{ start: string; end: string }> = []
    orderedDates.forEach((date) => {
        const currentGroup = groups[groups.length - 1]
        if (currentGroup) {
            const nextDate = new Date(`${currentGroup.end}T00:00:00.000Z`)
            nextDate.setUTCDate(nextDate.getUTCDate() + 1)
            if (nextDate.toISOString().slice(0, 10) === date) {
                currentGroup.end = date
                return
            }
        }
        groups.push({ start: date, end: date })
    })

    return groups
        .map(({ start, end }) => start === end ? formatter(start) : `${formatter(start)} - ${formatter(end)}`)
        .join(", ")
}

function isSalesManagerRole(role: string, position: string) {
    const normalizedRole = role.toUpperCase().trim()
    const normalizedPosition = position.toUpperCase().trim()
    return normalizedRole.includes("MANAGER") ||
        normalizedRole === "SALES HEAD" ||
        normalizedRole === "SUPER ADMIN" ||
        normalizedPosition.includes("MANAGER") ||
        normalizedPosition.includes("SALES HEAD")
}

function getAppointmentContacts(appointment: any) {
    const splitValues = (value: unknown) =>
        typeof value === "string" ? value.split(",").map((part) => part.trim()) : []
    const names = splitValues(appointment?.contactPerson)
    const designations = splitValues(appointment?.designation)
    const emails = splitValues(appointment?.email)
    const numbers = splitValues(appointment?.contactNumber)
    const count = Math.max(names.length, designations.length, emails.length, numbers.length)

    return Array.from({ length: count }, (_, index) => ({
        name: names[index] || "",
        designation: designations[index] || "",
        email: emails[index] || "",
        number: numbers[index] || "",
    })).filter((contact) => contact.name || contact.designation || contact.email || contact.number)
}

export default function AppointmentDetailsPage() {
    const params = useParams() as { id: string }
    const id = params.id
    const router = useRouter()

    const [loading, setLoading] = React.useState(true)
    const [data, setData] = React.useState<any>(null)
    const [submitterName, setSubmitterName] = React.useState("")
    const [userContext, setUserContext] = React.useState({ role: "", id: "", refId: "", name: "", profilePicture: "", dept: "", userRole: "", position: "", engiconnectRole: "" })
    const [actionLoading, setActionLoading] = React.useState(false)
    const [hasSiteVisitAccess, setHasSiteVisitAccess] = React.useState(false)
    const [confNotes, setConfNotes] = React.useState("")
    const [resultAttachments, setResultAttachments] = React.useState<SiteVisitNoteAttachment[]>([])
    const [uploadingResultFiles, setUploadingResultFiles] = React.useState(false)
    const [cancelReason, setCancelReason] = React.useState("")
    const [cancelDialogOpen, setCancelDialogOpen] = React.useState(false)
    const [revisionDialogOpen, setRevisionDialogOpen] = React.useState(false)
    const [revisionReason, setRevisionReason] = React.useState("")
    const [isResultsDialogOpen, setIsResultsDialogOpen] = React.useState(false)

    const [countdown, setCountdown] = React.useState("00:00:00")
    const [isOverdue, setIsOverdue] = React.useState(false)
    const [isDetailsCollapsed, setIsDetailsCollapsed] = React.useState(false)
    const [timeElapsed, setTimeElapsed] = React.useState("0h 0m")
    const [availablePics, setAvailablePics] = React.useState<SiteVisitPicOption[]>([])
    const [siteVisitUsers, setSiteVisitUsers] = React.useState<SiteVisitUser[]>([])
    const [protocolLabels, setProtocolLabels] = React.useState<string[]>([])
    const [selectedAssignees, setSelectedAssignees] = React.useState<string[]>([])
    const [selectedAppointmentDates, setSelectedAppointmentDates] = React.useState<string[]>([])
    const [assignmentDateMode, setAssignmentDateMode] = React.useState<"multiple" | "range">("multiple")

    const storedStatus = String(data?.status || "PENDING").trim()
    const status = getSiteVisitWorkflowStatus(storedStatus, data?.site_visit_revision)
    const siteVisitRevision = parseSiteVisitRevision(data?.site_visit_revision)
    const newWorkflow = isNewSiteVisitWorkflow(data?.updatedAt ?? data?.updated_at)
    const userDeptUpper = userContext.dept.toUpperCase().trim()
    const userRoleUpper = userContext.userRole.toUpperCase().trim()
    const isTsmUser = userRoleUpper.includes("TERRITORY SALES MANAGER") || userRoleUpper === "TSM"
    const isSalesManagerUser = userDeptUpper === "SALES" &&
        isSalesManagerRole(userContext.userRole, userContext.position)
    const isEngineeringManagerUser = userDeptUpper === "ENGINEERING" &&
        userContext.engiconnectRole.trim().toUpperCase() === "MANAGER"
    const isEngineeringLeaderUser = userDeptUpper === "ENGINEERING" &&
        (userRoleUpper.includes("LEADER") || userContext.position.toUpperCase().includes("LEADER"))
    const assignedPicReferences = splitSiteVisitPicValues(data?.pic)
        .map((referenceId) => referenceId.trim().toUpperCase())
    const isAssignedCoEngineer = Boolean(
        userContext.refId &&
        assignedPicReferences.includes(userContext.refId.trim().toUpperCase())
    )
    const resultProgress = getSiteVisitResultProgress(data?.confirmationNotes, data?.pic)
    const isCoEngineerCollectionStage = [
        "SITE VISIT FORWARD TO CO-ENGINEERS",
        "SITE VISIT WAITING FOR RESULTS OF OTHER CO-ENGINEERS",
    ].includes(status)
    const hasCurrentUserSubmittedResult = Boolean(
        userContext.refId &&
        hasSiteVisitResultFrom(data?.confirmationNotes, data?.pic, userContext.refId)
    )
    const canAccessSiteVisitAppointment = hasSiteVisitAccess || (newWorkflow && isAssignedCoEngineer)
    const isRequestor = userContext.id === data?.submittedBy || userContext.refId === data?.submittedBy
    const revisionPending = siteVisitRevision?.decision === "PENDING"
    const revisionPreviousStatus = getSiteVisitRevisionPreviousStatus(status)
    const revisionDecisionRole = getSiteVisitRevisionDecisionRole(status)
    const revisionRequestorId = String(
        status === "SITE VISIT FORWARD TO TSM"
            ? data?.submittedBy || data?.submitted_by || ""
            : data?.site_visit_stage_entered_by_id || data?.last_modified_by || "",
    ).trim()
    const revisionRequestorMatches = [userContext.id, userContext.refId].some((ownerId) =>
        Boolean(ownerId) && revisionRequestorId.toLowerCase() === ownerId.toLowerCase()
    )
    const configuredDecisionOwnerId = revisionDecisionRole === "TSM"
        ? String(data?.tsm || "").trim()
        : revisionDecisionRole === "SALES_MANAGER"
            ? String(data?.salesHead || data?.sales_head || "").trim()
            : ""
    const revisionDecisionOwnerId = revisionDecisionRole
        ? configuredDecisionOwnerId && !["NOT_SET", "---"].includes(configuredDecisionOwnerId.toUpperCase())
            ? configuredDecisionOwnerId
            : `ROLE:${revisionDecisionRole}`
        : String(data?.site_visit_stage_entered_by_id || data?.last_modified_by || "").trim()
    const isLegacySalesReviewer = userDeptUpper === "SALES" &&
        isSalesManagerRole(userContext.userRole, userContext.position)
    const canRequestRevision = Boolean(
        revisionPreviousStatus &&
        status !== "SITE VISIT RESULT FORWARD TO SALES" &&
        !revisionPending &&
        (newWorkflow
            ? Boolean(revisionDecisionRole && revisionRequestorMatches)
            : canAccessSiteVisitAppointment && status === "CONFIRMED" && isLegacySalesReviewer),
    )
    const isRevisionDecisionRole = siteVisitRevision?.decision_role === "TSM"
        ? isTsmUser
        : siteVisitRevision?.decision_role === "SALES_MANAGER"
            ? isSalesManagerUser
            : siteVisitRevision?.decision_role === "ENGINEERING_MANAGER"
                ? isEngineeringManagerUser
                : siteVisitRevision?.decision_role === "CO_ENGINEER"
                    ? isAssignedCoEngineer
                    : siteVisitRevision?.decision_role === "ENGINEERING_LEADER"
                        ? isEngineeringLeaderUser
                        : siteVisitRevision?.decision_role === "SALES_REVIEWER"
                            ? userDeptUpper === "SALES" &&
                              isSalesManagerRole(userContext.userRole, userContext.position)
                            : false
    const revisionOwnerMatches = [userContext.id, userContext.refId].some((ownerId) =>
        Boolean(ownerId) && siteVisitRevision?.previous_owner_id.toLowerCase() === ownerId.toLowerCase()
    )
    const canDecideRevision = Boolean(
        revisionPending &&
        siteVisitRevision?.current_status === status &&
        (siteVisitRevision.decision_role
            ? isRevisionDecisionRole &&
              (siteVisitRevision.previous_owner_id.startsWith("ROLE:") || revisionOwnerMatches)
            : revisionOwnerMatches) &&
        canAccessSiteVisitAppointment,
    )
    const canManagerBypassLeaderApproval = newWorkflow &&
        !revisionPending &&
        canAccessSiteVisitAppointment &&
        isEngineeringManagerUser &&
        isAssignedCoEngineer &&
        isCoEngineerCollectionStage &&
        resultProgress.allSubmitted
    const isEngineeringManagerAssignmentStage =
        status === "SITE VISIT FORWARD TO ENGINEERING MANAGER" && !resultProgress.hasAnyResult
    const isEngineeringManagerReviewStage =
        status === "SITE VISIT FORWARD TO ENGINEERING MANAGER" &&
        resultProgress.hasAnyResult &&
        resultProgress.allSubmitted
    const newWorkflowStep = getNewSiteVisitWorkflowStep(
        status,
        resultProgress.hasAnyResult,
        resultProgress.allSubmitted,
    )
    const newWorkflowStepLabels = [
        "Forward to TSM",
        "Forward to Sales Head",
        "Engineering Manager Assignment",
        "Forward to Co-Engineers",
        "Waiting for Other Co-Engineers",
        status === "SITE VISIT RESULT FORWARD TO ENGINEERING LEADER"
            ? "Forwarded to Engineering Leader"
            : canManagerBypassLeaderApproval
                ? "Manager Bypass or Leader Approval"
                : "Engineering Leader Approval",
        "Engineering Manager Forward Result to Sales",
        "Result Forwarded to Sales",
    ]
    const selectedCalendarDates = React.useMemo(
        () => selectedAppointmentDates
            .map((date) => parseCalendarDate(date))
            .filter((date): date is Date => Boolean(date)),
        [selectedAppointmentDates]
    )
    const selectedVisitRange = selectedCalendarDates.length
        ? {
            from: selectedCalendarDates[0],
            to: selectedCalendarDates[selectedCalendarDates.length - 1],
        }
        : undefined

    React.useEffect(() => {
        if (!data?.id) return
        const dates = getAppointmentDates(data.appointmentDates ?? data.appointment_dates)
        if (dates.length > 0) {
            setSelectedAppointmentDates(dates)
            return
        }

        const startDate = parseCalendarDate(data.siteVisitStartDate || data.site_visit_start_date)
        const endDate = parseCalendarDate(data.siteVisitEndDate || data.site_visit_end_date) || startDate
        setSelectedAppointmentDates(startDate ? expandCalendarRange({ from: startDate, to: endDate }) : [])
    }, [
        data?.id,
        data?.appointmentDates,
        data?.appointment_dates,
        data?.siteVisitStartDate,
        data?.site_visit_start_date,
        data?.siteVisitEndDate,
        data?.site_visit_end_date,
    ])
    React.useEffect(() => {
        let isActive = true

        const fetchSiteVisitUsers = async () => {
            try {
                const response = await fetch("/api/user")
                if (!response.ok) throw new Error(`User lookup failed (${response.status})`)

                const users = await response.json()
                if (!Array.isArray(users)) throw new Error("User lookup returned an invalid response")
                if (isActive) setSiteVisitUsers(users)
            } catch (error) {
                console.error("SITE_VISIT_PIC_USERS_ERROR", error)
                if (isActive) toast.error("Unable to load engineer names.")
            }
        }

        fetchSiteVisitUsers()
        return () => { isActive = false }
    }, [])

    // FETCH PROTOCOL LABELS AND AVAILABLE PICS
    React.useEffect(() => {
        if (!data?.protocols || data.protocols.length === 0) return;

        const fetchProtocols = async () => {
            try {
                const protocolIds = Array.isArray(data.protocols) ? data.protocols : [data.protocols];
                const dbProtocols = await getSiteVisitProtocols();
                const protocolById = new Map(dbProtocols.map((protocol) => [protocol.id, protocol]));
                const matched = dbProtocols.filter((proto) => protocolIds.includes(proto.id));
                    
                    // Update Labels for display
                setProtocolLabels(protocolIds.map((id: string) =>
                    protocolById.get(id)?.label || SITE_VISIT_PROTOCOL_LABELS[id] || id
                ));

                    // LOGIC: Show all PICS from ALL selected protocols, handle single string or array!
                    let finalPics: any[] = [];
                    finalPics = Array.from(new Set(matched.flatMap(p => {
                        const picValue = p.pic;
                        if (Array.isArray(picValue)) {
                            return picValue.map((name: string) => name.trim().toUpperCase());
                        }
                        return [];
                    })));
                    
                    // If no PICS found in selected protocols, fall back to all possible PICS from all protocols
                    if (finalPics.length === 0) {
                        finalPics = Array.from(new Set(dbProtocols.flatMap(p => {
                            const picValue = p.pic;
                            if (Array.isArray(picValue)) {
                                return picValue.map((name: string) => name.trim().toUpperCase());
                            }
                            return [];
                        })));
                    }

                    if (finalPics.length === 0) {
                        finalPics = ["ENGINEERING_STAFF"];
                    }

                    const eligibleAssigneeUsers = siteVisitUsers.filter((user) =>
                        Boolean(user.engiconnect_role?.trim()) &&
                        user.Department?.trim().toUpperCase() === "ENGINEERING" &&
                        user.Status?.trim().toUpperCase() === "ACTIVE"
                    );
                    let picOptions = getSiteVisitPicOptions(finalPics, eligibleAssigneeUsers);
                    if (
                        picOptions.length === 0 &&
                        finalPics.some((pic) => pic.trim().toUpperCase() === "ENGINEERING_STAFF")
                    ) {
                        picOptions = eligibleAssigneeUsers
                            .filter((user) => user.ReferenceID)
                            .map((user) => ({
                                referenceId: user.ReferenceID?.trim() || "",
                                name: `${user.Firstname || ""} ${user.Lastname || ""}`.trim(),
                            }))
                            .filter((pic) => pic.referenceId && pic.name);
                    }

                    setAvailablePics(picOptions);
            } catch (err) { console.error("PROTOCOL_SYNC_ERROR", err); }
        };
        fetchProtocols();
    }, [data?.protocols, siteVisitUsers]);

    // PRE-FILL SELECTED ASSIGNEES IF ALREADY ASSIGNED
    React.useEffect(() => {
        if (data?.pic && data.pic !== "UNASSIGNED") {
            const currentPics = splitSiteVisitPicValues(data.pic);
            setSelectedAssignees(currentPics);
        }
    }, [data?.pic]);

    // SLA & ELAPSED TIMER LOGIC
    React.useEffect(() => {
        const timerInterval = setInterval(() => {
            let referenceTime = data?.createdAt
            let hoursLimit = 24 // Default SLA 24h

            if (status === "CONFIRMED") {
                referenceTime = data?.confirmedAt
                hoursLimit = 12 // Manager approval SLA 12h
            }

            if (referenceTime) {
                const startTs = referenceTime.seconds * 1000
                const start = new Date(startTs).getTime()
                const limit = start + (hoursLimit * 60 * 60 * 1000)
                const now = new Date().getTime()
                
                // SLA Countdown
                const diff = limit - now
                const absDiff = Math.abs(diff)
                const h = Math.floor(absDiff / (1000 * 60 * 60))
                const m = Math.floor((absDiff % (1000 * 60 * 60)) / (1000 * 60))
                const s = Math.floor((absDiff % (1000 * 60)) / 1000)
                setCountdown(`${diff < 0 ? '-' : ''}${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`)
                setIsOverdue(diff < 0)

                // Time Elapsed since creation
                const creationTs = data.createdAt?.seconds * 1000
                if (creationTs) {
                    const elapsed = now - creationTs
                    const eh = Math.floor(elapsed / (1000 * 60 * 60))
                    const em = Math.floor((elapsed % (1000 * 60 * 60)) / (1000 * 60))
                    setTimeElapsed(`${eh}h ${em}m`)
                }
            }
        }, 1000)
        return () => clearInterval(timerInterval)
    }, [data, status])

    React.useEffect(() => {
        let isActive = true
        const storedId = localStorage.getItem("userId")
        if (!storedId) return

        const loadUserContext = async () => {
            try {
                const response = await fetch(`/api/user?id=${encodeURIComponent(storedId)}`)
                if (!response.ok) throw new Error(`User lookup failed (${response.status})`)
                const user = await response.json()

                try {
                    const permissionResponse = await fetch(`/api/permissions/check?userId=${encodeURIComponent(storedId)}`)
                    if (!permissionResponse.ok) {
                        throw new Error(`Permission check failed (${permissionResponse.status})`)
                    }
                    const permissionData = await permissionResponse.json()
                    if (isActive) {
                        setHasSiteVisitAccess(
                            permissionData.bypass === true || permissionData.services?.siteVisit === true
                        )
                    }
                } catch (permissionError) {
                    console.error("SITE_VISIT_PERMISSION_ERROR", permissionError)
                    if (isActive) setHasSiteVisitAccess(false)
                }

                const firestoreRole = (user.engiconnect_role || user.Role || user.role || user.Position || "").toUpperCase()
                const position = (user.Position || "").toUpperCase()
                const roleCode = (user.RoleCode || "").toUpperCase()
                const mongoRole = (user.Role || "").toUpperCase()
                const combinedRole = firestoreRole.includes("MANAGER") || firestoreRole.includes("LEADER")
                    ? firestoreRole
                    : position.includes("MANAGER") || position.includes("LEADER") ||
                      roleCode.includes("MANAGER") || roleCode.includes("LEADER") ||
                      mongoRole.includes("MANAGER") || mongoRole.includes("LEADER")
                      ? (position.includes("ENGINEERING") ? "ENGINEERING MANAGER" : "MANAGER")
                      : roleCode || mongoRole || "STAFF"

                if (isActive) {
                    setUserContext({
                        role: user.Department?.toLowerCase() || "",
                        id: storedId,
                        refId: user.ReferenceID || "",
                        name: user.Firstname + " " + user.Lastname,
                        profilePicture: user.ProfilePicture || "",
                        dept: user.Department?.toLowerCase() || "",
                        userRole: combinedRole,
                        position: user.Position || "",
                        engiconnectRole: user.engiconnect_role || "",
                    })
                }
            } catch (error) {
                console.error("SITE_VISIT_USER_CONTEXT_ERROR", error)
                if (isActive) toast.error("Unable to load your Site Visit permissions.")
            }
        }

        loadUserContext()
        return () => { isActive = false }
    }, [])

    React.useEffect(() => {
        let isActive = true
        let fetchInProgress = false
        let resolvedSubmitterId = ""
        setLoading(true)
        setData(null)
        setSubmitterName("")

        const supabase = getAppointmentSupabaseClient()
        const fetchAppointment = async () => {
            if (!isActive || fetchInProgress) return
            fetchInProgress = true
            try {
                const { data: row, error } = await supabase
                    .from("appointments")
                    .select("*")
                    .eq("id", id)
                    .maybeSingle()

                if (error) throw error
                if (!isActive) return
                if (!row) {
                    setData(null)
                    setLoading(false)
                    return
                }

                const appointmentData = normalizeAppointment(row)
                setData(appointmentData)
                setConfNotes((previous) => previous || (
                    isNewSiteVisitWorkflow(appointmentData.updatedAt)
                        ? ""
                        : appointmentData.confirmationNotes || ""
                ))
                setLoading(false)

                if (
                    appointmentData.submittedBy &&
                    appointmentData.submittedBy !== "SYSTEM" &&
                    appointmentData.submittedBy !== resolvedSubmitterId
                ) {
                    resolvedSubmitterId = appointmentData.submittedBy
                    try {
                        const response = await fetch(`/api/user?id=${encodeURIComponent(appointmentData.submittedBy)}`)
                        if (!response.ok) throw new Error(`Submitter lookup failed (${response.status})`)
                        const submitter = await response.json()
                        if (isActive && submitter?.Firstname) {
                            setSubmitterName(`${submitter.Firstname} ${submitter.Lastname}`)
                        }
                    } catch (error) {
                        console.error("SUBMITTER_FETCH_ERROR", error)
                    }
                }
            } catch (error) {
                console.error("APPOINTMENT_FETCH_ERROR", error)
                if (isActive) setLoading(false)
            } finally {
                fetchInProgress = false
            }
        }

        const channel = supabase
            .channel(`appointment-${id}`)
            .on("postgres_changes", {
                event: "*",
                schema: "public",
                table: "appointments",
                filter: `id=eq.${id}`,
            }, () => { void fetchAppointment() })
            .subscribe((channelStatus, error) => {
                if (channelStatus === "CHANNEL_ERROR" || channelStatus === "TIMED_OUT") {
                    console.error("APPOINTMENT_REALTIME_ERROR", error || channelStatus)
                }
            })

        void fetchAppointment()
        const refreshInterval = window.setInterval(() => {
            if (document.visibilityState === "visible") void fetchAppointment()
        }, 5000)

        return () => {
            isActive = false
            window.clearInterval(refreshInterval)
            void supabase.removeChannel(channel)
        }
    }, [id])

    React.useEffect(() => {
        const viewerId = userContext.id
        const currentStatus = status
        if (!viewerId || !data?.id || !currentStatus || data.viewedStatusByUser?.[viewerId] === currentStatus) return

        let isActive = true
        markSiteVisitStatusViewed(String(data.id), viewerId, currentStatus)
            .then((viewedStatusByUser) => {
                if (!isActive) return
                setData({ ...data, viewedStatusByUser })
            })
            .catch((error) => {
                if (!isActive) return
                console.error("SITE_VISIT_VIEWED_STATUS_ERROR", error)
                toast.error("Unable to update the Site Visit notification.")
            })

        return () => { isActive = false }
    }, [data?.id, data?.viewedStatusByUser, status, userContext.id])

    const handleStatusUpdate = async (newStatus: string, additionalData: Record<string, unknown> = {}) => {
        const isRequestorResubmitting = newWorkflow &&
            status === "PENDING" &&
            newStatus.toUpperCase() === "SITE VISIT FORWARD TO TSM" &&
            siteVisitRevision?.decision === "ACCEPTED" &&
            isRequestor
        if (!canAccessSiteVisitAppointment && !isRequestorResubmitting) {
            toast.error("Your role does not have Site Visit permission.")
            return
        }
        if (revisionPending) {
            toast.error("This Site Visit is paused while its revision request is awaiting a decision.")
            return
        }
        const nextStatus = newStatus.toUpperCase()
        const currentStatus = status
        const hasAssignmentPayload = typeof additionalData.pic === "string" &&
            Boolean(additionalData.pic.trim()) &&
            Array.isArray(additionalData.appointment_dates) &&
            additionalData.appointment_dates.length > 0
        let canUpdateTransition = false
        if (newWorkflow) {
            canUpdateTransition =
                (currentStatus === "PENDING" &&
                    nextStatus === "SITE VISIT FORWARD TO TSM" &&
                    parseSiteVisitRevision(data?.site_visit_revision)?.decision === "ACCEPTED" &&
                    (userContext.id === data?.submittedBy || userContext.refId === data?.submittedBy)) ||
                (currentStatus === "SITE VISIT FORWARD TO TSM" &&
                    nextStatus === "SITE VISIT FORWARD TO SALES HEAD" && isTsmUser) ||
                (currentStatus === "SITE VISIT FORWARD TO SALES HEAD" &&
                    nextStatus === "SITE VISIT FORWARD TO ENGINEERING MANAGER" && isSalesManagerUser) ||
                (currentStatus === "SITE VISIT FORWARD TO ENGINEERING MANAGER" &&
                    nextStatus === "SITE VISIT FORWARD TO CO-ENGINEERS" &&
                    isEngineeringManagerUser &&
                    !resultProgress.hasAnyResult &&
                    hasAssignmentPayload) ||
                (currentStatus === "SITE VISIT FORWARD TO CO-ENGINEERS" &&
                    nextStatus === currentStatus &&
                    isEngineeringManagerUser &&
                    !resultProgress.hasAnyResult &&
                    hasAssignmentPayload) ||
                (["SITE VISIT FORWARD TO CO-ENGINEERS", "SITE VISIT WAITING FOR RESULTS OF OTHER CO-ENGINEERS"].includes(currentStatus) &&
                    nextStatus === "SITE VISIT RESULT ACKNOWLEDGED BY ENGINEERING LEADER" &&
                    isEngineeringLeaderUser && resultProgress.allSubmitted) ||
                (["SITE VISIT FORWARD TO CO-ENGINEERS", "SITE VISIT WAITING FOR RESULTS OF OTHER CO-ENGINEERS"].includes(currentStatus) &&
                    nextStatus === "SITE VISIT RESULT FORWARD TO ENGINEERING LEADER" &&
                    isEngineeringManagerUser && isAssignedCoEngineer && resultProgress.allSubmitted) ||
                (["SITE VISIT FORWARD TO CO-ENGINEERS", "SITE VISIT WAITING FOR RESULTS OF OTHER CO-ENGINEERS"].includes(currentStatus) &&
                    nextStatus === "SITE VISIT RESULT FORWARD TO SALES" &&
                    isEngineeringManagerUser && isAssignedCoEngineer && resultProgress.allSubmitted) ||
                (currentStatus === "SITE VISIT RESULT FORWARD TO ENGINEERING LEADER" &&
                    nextStatus === "SITE VISIT RESULT ACKNOWLEDGED BY ENGINEERING LEADER" &&
                    isEngineeringLeaderUser && resultProgress.allSubmitted) ||
                (["SITE VISIT RESULT ACKNOWLEDGED BY ENGINEERING LEADER", "SITE VISIT FORWARD TO ENGINEERING MANAGER", "SITE VISIT RESULT ACKNOWLEDGED BY ENGINEERING MANAGER"].includes(currentStatus) &&
                    nextStatus === "SITE VISIT RESULT FORWARD TO SALES" &&
                    isEngineeringManagerUser && resultProgress.allSubmitted) ||
                (nextStatus === "SITE VISIT CANCELLED" &&
                    canAccessSiteVisitAppointment &&
                    !isSiteVisitTerminalStatus(currentStatus))
        } else {
            canUpdateTransition = nextStatus === "COMPLETED"
                ? isSalesManagerUser
                : userDeptUpper === "ENGINEERING" || userDeptUpper === "IT"
        }
        if (!canUpdateTransition) {
            toast.error("Your role is not authorized for this workflow step.")
            return
        }
        setActionLoading(true)
        const toastId = toast.loading(`Updating status to ${newStatus.toLowerCase()}...`)
        try {
            const supabase = getAppointmentSupabaseClient()
            const normalizedAdditionalData: Record<string, any> = {
                ...additionalData,
            }
            if ("confirmationNotes" in normalizedAdditionalData) {
                normalizedAdditionalData.confirmation_notes = normalizedAdditionalData.confirmationNotes
                delete normalizedAdditionalData.confirmationNotes
            }

            const previousTimestamp = typeof data?.updated_at === "string"
                ? Date.parse(data.updated_at)
                : Number.NaN
            const requiresUpdatedAtCheck = newWorkflow
            const now = requiresUpdatedAtCheck
                ? new Date(Math.max(
                    Date.now(),
                    Number.isFinite(previousTimestamp) ? previousTimestamp + 1 : Date.now(),
                )).toISOString()
                : new Date().toISOString()
            const timestampFields: Record<string, { at: string; by: string }> = {
                CONFIRMED: { at: "confirmed_at", by: "confirmed_by" },
                COMPLETED: { at: "completed_at", by: "completed_by" },
                "SITE VISIT CANCELLED": { at: "cancelled_at", by: "cancelled_by" },
            }
            const statusFields = timestampFields[nextStatus]
            let updateQuery = supabase
                .from("appointments")
                .update({
                    status: nextStatus,
                    updated_at: now,
                    last_modified_by: userContext.id,
                    ...(statusFields ? {
                        [statusFields.at]: now,
                        [statusFields.by]: userContext.name,
                    } : {}),
                    ...(nextStatus !== currentStatus
                        ? { site_visit_stage_entered_by_id: userContext.id }
                        : {}),
                    ...normalizedAdditionalData,
                })
                .eq("id", id)
                .eq("status", storedStatus)
            if (requiresUpdatedAtCheck) {
                updateQuery = data?.updated_at == null
                    ? updateQuery.is("updated_at", null)
                    : updateQuery.eq("updated_at", data.updated_at)
            }
            const revisionFilter = serializeSiteVisitRevisionFilter(data?.site_visit_revision)
            updateQuery = revisionFilter === null
                ? updateQuery.is("site_visit_revision", null)
                : updateQuery.eq("site_visit_revision", revisionFilter)
            const { data: updatedRow, error } = await updateQuery.select("*").maybeSingle()

            if (error) throw error
            if (!updatedRow) throw new Error("The appointment changed. Refresh and review the latest record.")
            setData((current: any) => current
                ? normalizeAppointment({
                    ...current,
                    ...normalizedAdditionalData,
                    status: nextStatus,
                    updated_at: now,
                    ...(statusFields ? {
                        [statusFields.at]: now,
                        [statusFields.by]: userContext.name,
                    } : {}),
                })
                : current)
            if (nextStatus === "SITE VISIT CANCELLED") {
                setCancelDialogOpen(false)
                setCancelReason("")
            }
            toast.success(`Visit successfully marked as ${newStatus.toLowerCase()}.`, { id: toastId })
        } catch (err) {
            console.error("SITE_VISIT_STATUS_UPDATE_ERROR", err)
            toast.error(err instanceof Error ? err.message : "Failed to update status.", { id: toastId })
        } finally {
            setActionLoading(false)
        }
    }

    const handleResultFilesChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const input = event.currentTarget
        const files = Array.from(input.files ?? [])
        input.value = ""
        if (files.length === 0) return

        setUploadingResultFiles(true)
        try {
            for (const file of files) {
                if (
                    !file.name.toLowerCase().endsWith(".pdf") ||
                    (file.type && file.type !== "application/pdf" && file.type !== "application/octet-stream") ||
                    file.size === 0 ||
                    file.size > 10 * 1024 * 1024
                ) {
                    toast.error(`${file.name}: select a valid PDF no larger than 10 MB.`)
                    continue
                }

                try {
                    const body = new FormData()
                    body.append("file", file)
                    body.append("uploadType", "result")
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
                    const name = uploaded.name
                    const url = uploaded.url
                    if (typeof name !== "string" || typeof url !== "string" || new URL(url).protocol !== "https:") {
                        throw new Error("The PDF upload returned an invalid response.")
                    }
                    setResultAttachments((current) => [...current, { name, url }])
                } catch (reason) {
                    console.error(`Failed to upload Site Visit result PDF "${file.name}":`, reason)
                    toast.error(`${file.name}: ${reason instanceof Error ? reason.message : "Upload failed."}`)
                }
            }
        } finally {
            setUploadingResultFiles(false)
        }
    }

    const handleCoEngineerSubmitResult = async () => {
        if (
            !isAssignedCoEngineer ||
            !userContext.refId ||
            !isCoEngineerCollectionStage ||
            hasCurrentUserSubmittedResult ||
            !confNotes.trim() ||
            uploadingResultFiles
        ) {
            toast.error("Only an assigned co-engineer who has not submitted yet can add a visit result.")
            return
        }
        if (!userContext.id) {
            toast.error("Your user identity could not be verified. Please sign in again.")
            return
        }

        setActionLoading(true)
        const toastId = toast.loading("Submitting your Site Visit result...")
        try {
            const supabase = getAppointmentSupabaseClient()
            let updatedRow: Record<string, unknown> | null = null

            for (let attempt = 0; attempt < 3 && !updatedRow; attempt += 1) {
                const { data: current, error: fetchError } = await supabase
                    .from("appointments")
                    .select("status,pic,confirmation_notes,updated_at,site_visit_revision")
                    .eq("id", id)
                    .maybeSingle()
                if (fetchError) throw fetchError
                if (!current) throw new Error("The Site Visit appointment could not be found.")
                if (parseSiteVisitRevision(current.site_visit_revision)?.decision === "PENDING") {
                    throw new Error("This Site Visit is paused while its revision request is awaiting a decision.")
                }

                const currentStatus = getSiteVisitWorkflowStatus(
                    String(current.status || ""),
                    current.site_visit_revision,
                )
                const currentProgress = getSiteVisitResultProgress(current.confirmation_notes, current.pic)
                if (![
                    "SITE VISIT FORWARD TO CO-ENGINEERS",
                    "SITE VISIT WAITING FOR RESULTS OF OTHER CO-ENGINEERS",
                ].includes(currentStatus)) {
                    throw new Error("The Site Visit is no longer collecting co-engineer results.")
                }
                if (!currentProgress.assignedReferences.some((referenceId) =>
                    referenceId.toUpperCase() === userContext.refId.toUpperCase()
                )) {
                    throw new Error("You are no longer assigned to this Site Visit.")
                }
                if (hasSiteVisitResultFrom(current.confirmation_notes, current.pic, userContext.refId)) {
                    throw new Error("You have already submitted a result for this Site Visit.")
                }

                const currentUpdatedAt = typeof current.updated_at === "string"
                    ? Date.parse(current.updated_at)
                    : Number.NaN
                const now = new Date(Math.max(
                    Date.now(),
                    Number.isFinite(currentUpdatedAt) ? currentUpdatedAt + 1 : Date.now(),
                )).toISOString()
                const confirmationNotes = appendSiteVisitEngineerResult(current.confirmation_notes, {
                    referenceId: userContext.refId,
                    name: userContext.name,
                    notes: confNotes.trim(),
                    submittedAt: now,
                    attachments: resultAttachments,
                })
                const updatedProgress = getSiteVisitResultProgress(confirmationNotes, current.pic)
                const nextStatus =
                    updatedProgress.submittedCount < updatedProgress.totalAssigned
                        ? "SITE VISIT WAITING FOR RESULTS OF OTHER CO-ENGINEERS"
                        : currentStatus === "SITE VISIT WAITING FOR RESULTS OF OTHER CO-ENGINEERS"
                            ? currentStatus
                            : "SITE VISIT FORWARD TO CO-ENGINEERS"

                let updateQuery = supabase
                    .from("appointments")
                    .update({
                        confirmation_notes: confirmationNotes,
                        status: nextStatus,
                        updated_at: now,
                        last_modified_by: userContext.id,
                        ...(nextStatus !== currentStatus
                            ? { site_visit_stage_entered_by_id: userContext.id }
                            : {}),
                    })
                    .eq("id", id)
                    .eq("status", current.status)
                updateQuery = current.pic === null
                    ? updateQuery.is("pic", null)
                    : updateQuery.eq("pic", current.pic)
                updateQuery = current.updated_at == null
                    ? updateQuery.is("updated_at", null)
                    : updateQuery.eq("updated_at", current.updated_at)
                const revisionFilter = serializeSiteVisitRevisionFilter(current.site_visit_revision)
                updateQuery = revisionFilter === null
                    ? updateQuery.is("site_visit_revision", null)
                    : updateQuery.eq("site_visit_revision", revisionFilter)

                const { data, error: updateError } = await updateQuery.select("*").maybeSingle()
                if (updateError) throw updateError
                updatedRow = data
            }

            if (!updatedRow) {
                throw new Error("The Site Visit changed or could not be updated. Refresh the appointment and verify your access before trying again.")
            }

            setData(normalizeAppointment(updatedRow))
            setConfNotes("")
            setResultAttachments([])
            toast.success("Your visit result was submitted.", { id: toastId })
        } catch (error) {
            console.error("SITE_VISIT_RESULT_SUBMIT_ERROR", error)
            toast.error(error instanceof Error ? error.message : "Failed to submit your visit result.", { id: toastId })
        } finally {
            setActionLoading(false)
        }
    }

    const handleCancel = async () => {
        if (revisionPending) {
            toast.error("Resolve the pending revision request before cancelling this Site Visit.")
            return
        }
        if (newWorkflow) {
            if (!canAccessSiteVisitAppointment || isSiteVisitTerminalStatus(status)) {
                toast.error("You cannot cancel this Site Visit at its current workflow stage.")
                return
            }
            if (!cancelReason.trim()) {
                toast.error("Please provide a reason for cancellation")
                return
            }
            await handleStatusUpdate("SITE VISIT CANCELLED", {
                cancel_reason: cancelReason.trim(),
                cancelled_by_id: userContext.id,
            })
            return
        }
        const isLegacyCancellationAuthorized =
            userContext.id === data?.submittedBy ||
            userContext.refId === data?.submittedBy ||
            userContext.role === "sales" ||
            userContext.role === "engineering" ||
            userContext.role === "it" ||
            userContext.role === "admin"
        if (!hasSiteVisitAccess || status !== "PENDING" || !isLegacyCancellationAuthorized) {
            toast.error("Your role does not have Site Visit permission.")
            return
        }
        if (!cancelReason.trim()) {
            toast.error("Please provide a reason for cancellation")
            return
        }
        setActionLoading(true)
        const toastId = toast.loading("Cancelling request...")
        try {
            const supabase = getAppointmentSupabaseClient()
            const now = new Date().toISOString()
            let updateQuery = supabase
                .from("appointments")
                .update({
                    status: "CANCELLED",
                    updated_at: now,
                    cancelled_at: now,
                    cancelled_by: userContext.name,
                    cancelled_by_id: userContext.id,
                    cancel_reason: cancelReason.trim(),
                    last_modified_by: userContext.id,
                })
                .eq("id", id)
                .eq("status", storedStatus)
            const revisionFilter = serializeSiteVisitRevisionFilter(data?.site_visit_revision)
            updateQuery = revisionFilter === null
                ? updateQuery.is("site_visit_revision", null)
                : updateQuery.eq("site_visit_revision", revisionFilter)
            const { data: cancelledRow, error } = await updateQuery.select("id").maybeSingle()
            if (error) throw error
            if (!cancelledRow) throw new Error("The appointment changed. Refresh and review the latest record.")
            toast.success("Request has been cancelled.", { id: toastId })
            setCancelDialogOpen(false)
            setCancelReason("")
        } catch (err) {
            console.error("SITE_VISIT_CANCEL_ERROR", err)
            toast.error(err instanceof Error ? err.message : "Failed to cancel request.", { id: toastId })
        } finally {
            setActionLoading(false)
        }
    }

    const handleRequestRevision = async () => {
        if (!canRequestRevision || !revisionPreviousStatus) {
            toast.error("Your role cannot request a revision at this workflow stage.")
            return
        }
        if (!revisionReason.trim()) {
            toast.error("Please provide a reason for the revision request.")
            return
        }
        if (!revisionDecisionOwnerId) {
            toast.error("The assigned reviewer could not be identified for this Site Visit.")
            return
        }
        if (!userContext.id) {
            toast.error("Your user identity could not be verified. Please sign in again.")
            return
        }

        const toastId = toast.loading("Sending revision request...")
        setActionLoading(true)
        try {
            const supabase = getAppointmentSupabaseClient()
            let returnStageEnteredById: string | null = null
            let previousStatus = revisionPreviousStatus
            if (status !== "SITE VISIT FORWARD TO TSM") {
                const { data: previousStage, error: previousStageError } = await supabase
                    .from("appointments_history")
                    .select("status,site_visit_revision,site_visit_stage_entered_by_id,last_modified_by")
                    .eq("id", id)
                    .order("version_number", { ascending: false })
                    .limit(200)
                if (previousStageError) throw previousStageError
                const previousStageRow = previousStage?.find((row) =>
                    getSiteVisitWorkflowStatus(String(row.status || ""), row.site_visit_revision) !== status
                )
                if (!previousStageRow) {
                    throw new Error("The earlier workflow stage could not be found in appointment history.")
                }
                previousStatus = getSiteVisitWorkflowStatus(
                    String(previousStageRow.status || ""),
                    previousStageRow.site_visit_revision,
                )
                if (!previousStatus || isSiteVisitCancelledStatus(previousStatus) || previousStatus === "COMPLETED") {
                    throw new Error("A valid previous workflow stage could not be identified.")
                }
                if (previousStatus !== "PENDING") {
                    returnStageEnteredById = String(
                        previousStageRow.site_visit_stage_entered_by_id || previousStageRow.last_modified_by || "",
                    ).trim() || null
                }
                if (previousStatus !== "PENDING" &&
                    previousStatus !== "SITE VISIT FORWARD TO TSM" &&
                    !returnStageEnteredById) {
                    throw new Error("The owner of the earlier workflow stage could not be identified.")
                }
            }
            const now = new Date().toISOString()
            const revision: SiteVisitRevision = {
                decision: "PENDING",
                ...(revisionDecisionRole ? { decision_role: revisionDecisionRole } : {}),
                current_status: status,
                previous_status: previousStatus,
                previous_owner_id: revisionDecisionOwnerId,
                return_stage_entered_by_id: returnStageEnteredById,
                requested_by_id: userContext.id,
                requested_by_name: userContext.name,
                requested_at: now,
                reason: revisionReason.trim(),
            }
            const revisionStatus = getSiteVisitRevisionStatusLabel(revision)
            const previousTimestamp = typeof data?.updated_at === "string"
                ? Date.parse(data.updated_at)
                : Number.NaN
            const nowWithRevision = new Date(Math.max(
                Date.now(),
                Number.isFinite(previousTimestamp) ? previousTimestamp + 1 : Date.now(),
            )).toISOString()
            let updateQuery = supabase
                .from("appointments")
                .update({
                    status: revisionStatus,
                    site_visit_revision: revision,
                    revision_remarks: revision.reason,
                    last_modified_by: userContext.id,
                    ...(newWorkflow ? { updated_at: nowWithRevision } : {}),
                })
                .eq("id", id)
                .eq("status", storedStatus)
            updateQuery = data?.updated_at == null
                ? updateQuery.is("updated_at", null)
                : updateQuery.eq("updated_at", data.updated_at)
            if (!newWorkflow) {
                const revisionFilter = serializeSiteVisitRevisionFilter(data?.site_visit_revision)
                updateQuery = revisionFilter === null
                    ? updateQuery.is("site_visit_revision", null)
                    : updateQuery.eq("site_visit_revision", revisionFilter)
            }
            const { data: updatedRow, error } = await updateQuery.select("*").maybeSingle()
            if (error) throw error
            if (!updatedRow) throw new Error("The Site Visit changed. Refresh and retry the revision request.")

            setData(normalizeAppointment(updatedRow))
            setRevisionDialogOpen(false)
            setRevisionReason("")
            toast.success("Revision request sent to the current-stage reviewer.", { id: toastId })
        } catch (error) {
            console.error("SITE_VISIT_REVISION_REQUEST_ERROR", error)
            toast.error(error instanceof Error ? error.message : "Failed to send the revision request.", { id: toastId })
        } finally {
            setActionLoading(false)
        }
    }

    const handleRevisionDecision = async (decision: Extract<SiteVisitRevisionDecision, "ACCEPTED" | "DECLINED">) => {
        const revision = parseSiteVisitRevision(data?.site_visit_revision)
        if (!revision || revision.decision !== "PENDING" || !canDecideRevision) {
            toast.error("Only the current-stage owner can decide this revision request.")
            return
        }
        const nextStatus = decision === "ACCEPTED" ? revision.previous_status : revision.current_status
        const now = new Date().toISOString()
        const previousTimestamp = typeof data?.updated_at === "string"
            ? Date.parse(data.updated_at)
            : Number.NaN
        const updatedAt = newWorkflow
            ? new Date(Math.max(
                Date.now(),
                Number.isFinite(previousTimestamp) ? previousTimestamp + 1 : Date.now(),
            )).toISOString()
            : undefined
        const resolvedRevision: SiteVisitRevision = {
            ...revision,
            decision,
            decided_by_id: userContext.id,
            decided_by_name: userContext.name,
            decided_at: now,
        }
        const revisionStatus = getSiteVisitRevisionStatusLabel(resolvedRevision)

        setActionLoading(true)
        const toastId = toast.loading(decision === "ACCEPTED" ? "Accepting revision..." : "Declining revision...")
        try {
            const supabase = getAppointmentSupabaseClient()
            const resetResults = decision === "ACCEPTED" &&
                shouldResetSiteVisitResultsOnRevision(revision.previous_status)
            let updateQuery = supabase
                .from("appointments")
                .update({
                    status: revisionStatus,
                    site_visit_revision: resolvedRevision,
                    last_modified_by: userContext.id,
                    ...(updatedAt ? { updated_at: updatedAt } : {}),
                    ...(decision === "ACCEPTED"
                        ? { site_visit_stage_entered_by_id: revision.return_stage_entered_by_id ?? null }
                        : {}),
                    ...(resetResults
                        ? {
                            confirmation_notes: null,
                            ...(revision.previous_status === "PENDING"
                                ? { confirmed_at: null, confirmed_by: null }
                                : {}),
                        }
                        : {}),
                })
                .eq("id", id)
                .eq("status", storedStatus)
            updateQuery = data?.updated_at == null
                ? updateQuery.is("updated_at", null)
                : updateQuery.eq("updated_at", data.updated_at)
            if (!newWorkflow) {
                const revisionFilter = serializeSiteVisitRevisionFilter(data?.site_visit_revision)
                updateQuery = revisionFilter === null
                    ? updateQuery.is("site_visit_revision", null)
                    : updateQuery.eq("site_visit_revision", revisionFilter)
            }
            const { data: updatedRow, error } = await updateQuery.select("*").maybeSingle()
            if (error) throw error
            if (!updatedRow) throw new Error("The revision request changed. Refresh and review the latest Site Visit.")

            setData(normalizeAppointment(updatedRow))
            toast.success(
                decision === "ACCEPTED"
                    ? `Revision accepted. Site Visit returned to ${nextStatus}.`
                    : "Revision declined. The current workflow stage is unchanged.",
                { id: toastId },
            )
        } catch (error) {
            console.error("SITE_VISIT_REVISION_DECISION_ERROR", error)
            toast.error(error instanceof Error ? error.message : "Failed to update the revision request.", { id: toastId })
        } finally {
            setActionLoading(false)
        }
    }

    const handleDownload = async (url: string) => {
        const toastId = toast.loading("Preparing download...")
        try {
            const response = await fetch(url)
            const blob = await response.blob()
            const blobUrl = window.URL.createObjectURL(blob)
            const link = document.createElement('a')
            link.href = blobUrl
            link.download = `Reference_${id.slice(-6).toUpperCase()}_Document.pdf`
            document.body.appendChild(link)
            link.click()
            link.remove()
            window.URL.revokeObjectURL(blobUrl)
            toast.success("Download complete.", { id: toastId })
        } catch (err) {
            toast.error("Failed to download the document.", { id: toastId })
        }
    }

    if (loading) return <LoadingScreen />

    const isEngineering = userContext.role === "it" || userContext.role === "engineering"
    const isSales = userContext.role === "sales"
    const canAcknowledge = hasSiteVisitAccess &&
        !revisionPending &&
        isSales &&
        isSalesManagerRole(userContext.userRole, userContext.position)
    const isStaff = isEngineering || userContext.role === "admin"
    
    const isEngDept = userDeptUpper === "ENGINEERING"
    const canAssignPersonnel = hasSiteVisitAccess && (userDeptUpper === "IT" || isEngDept)

    const isPending = status === "PENDING"
    const hasAssignedPersonnel = Boolean(
        data?.pic && String(data.pic).trim().toUpperCase() !== "UNASSIGNED"
    )
    const isCoEngineerStage = status === "SITE VISIT FORWARD TO CO-ENGINEERS"
    const canAssignNewWorkflowPersonnel = newWorkflow &&
        !revisionPending &&
        hasSiteVisitAccess &&
        isEngineeringManagerUser &&
        (isEngineeringManagerAssignmentStage || (isCoEngineerStage && !resultProgress.hasAnyResult)) &&
        !resultProgress.hasAnyResult
    const canSubmitNewWorkflowResult = newWorkflow &&
        !revisionPending &&
        canAccessSiteVisitAppointment &&
        isAssignedCoEngineer &&
        isCoEngineerCollectionStage &&
        !hasCurrentUserSubmittedResult
    const canReviewNewWorkflowResults = newWorkflow &&
        !revisionPending &&
        hasSiteVisitAccess &&
        isEngineeringLeaderUser &&
        (isCoEngineerCollectionStage || status === "SITE VISIT RESULT FORWARD TO ENGINEERING LEADER") &&
        resultProgress.hasAnyResult &&
        !canSubmitNewWorkflowResult
    const canEditAssignmentDates = newWorkflow
        ? canAssignNewWorkflowPersonnel && !revisionPending
        : canAssignPersonnel && isPending && !hasAssignedPersonnel
    const isConfirmed = status === "CONFIRMED"
    const isCompleted = status === "COMPLETED"
    const isCancelled = isSiteVisitCancelledStatus(status)
    const canCancelSiteVisit = newWorkflow
        ? canAccessSiteVisitAppointment && !revisionPending && !isSiteVisitTerminalStatus(status)
        : hasSiteVisitAccess && !revisionPending && isPending && (isRequestor || isSales || isStaff)
    const visitConfirmationPanel = (
        <div className="bg-slate-900 text-white p-3 rounded-xl shadow-xl border border-white/5 overflow-hidden group">
            <div className="flex items-center justify-between mb-2 border-b border-white/10 pb-2">
                <div className="flex items-center gap-2">
                    <div className="p-1 bg-blue-500 rounded text-white">
                        <Cpu size={12} />
                    </div>
                    <h3 className="text-[9px] font-black uppercase tracking-tight">Visit Confirmation</h3>
                </div>
                <div className="flex items-center gap-1.5">
                    <div className="size-1 rounded-full bg-blue-500 animate-pulse" />
                    <span className="text-[7px] font-bold text-blue-400 uppercase">Live</span>
                </div>
            </div>

            {data?.assignedAt && (
                <div className="flex items-center gap-1.5 text-[6px] text-slate-400 uppercase tracking-widest">
                    <User size={8} className="text-blue-400" />
                    <span>Assigned: {data.assignedBy || "System"} • {data.assignedAt?.toDate ? data.assignedAt.toDate().toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "N/A"}</span>
                </div>
            )}

            <div className="space-y-2">
                <div className="flex gap-1.5">
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => window.location.href = `viber://chat?number=${data.requestorPhone}`}
                        className="flex-1 bg-white/5 hover:bg-white/10 border-white/10 text-white rounded-lg font-bold uppercase text-[7px] h-7"
                    >
                        <Radio size={9} className="mr-1 text-blue-400" /> Viber
                    </Button>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                            navigator.clipboard.writeText(data.requestorPhone || "")
                            toast.success("Phone copied")
                        }}
                        className="bg-white/5 hover:bg-white/10 border-white/10 text-white rounded-lg font-bold uppercase text-[7px] h-7"
                    >
                        <Copy size={9} className="mr-1" /> Copy #
                    </Button>
                </div>

                <div className="space-y-1">
                    <Textarea
                        value={confNotes}
                        onChange={(e) => setConfNotes(e.target.value)}
                        className="min-h-[80px] rounded-lg bg-black/30 border-white/10 font-medium text-[12px] focus:border-blue-500/50 transition-all resize-none placeholder:text-slate-700 text-slate-100 p-2.5 shadow-inner leading-snug"
                        placeholder="Findings and actions taken during visit..."
                    />
                </div>

                <div>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-[8px] font-bold uppercase text-white hover:bg-white/10 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50">
                        {uploadingResultFiles ? <Loader2 className="size-3 animate-spin" /> : <Paperclip size={12} />}
                        {uploadingResultFiles ? "Uploading PDFs..." : "Attach PDFs"}
                        <input
                            type="file"
                            accept="application/pdf,.pdf"
                            multiple
                            disabled={uploadingResultFiles || actionLoading}
                            onChange={(event) => void handleResultFilesChange(event)}
                            className="sr-only"
                        />
                    </label>
                    <p className="mt-1 text-[7px] text-slate-400">PDF only, up to 10 MB each. Multiple files are allowed.</p>
                    {resultAttachments.length > 0 && (
                        <ul className="mt-2 space-y-1">
                            {resultAttachments.map((attachment, index) => (
                                <li key={`${attachment.url}-${index}`} className="flex items-center justify-between gap-2 rounded-md border border-white/10 bg-white/5 px-2 py-1.5 text-[8px]">
                                    <a
                                        href={getSiteVisitNoteViewerUrl(attachment.url)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex min-w-0 items-center gap-1.5 truncate text-blue-300 underline"
                                    >
                                        <FileText size={11} className="shrink-0" />
                                        <span className="truncate">{attachment.name}</span>
                                    </a>
                                    <button
                                        type="button"
                                        aria-label={`Remove ${attachment.name}`}
                                        disabled={uploadingResultFiles || actionLoading}
                                        onClick={() => setResultAttachments((current) =>
                                            current.filter((_, itemIndex) => itemIndex !== index)
                                        )}
                                        className="shrink-0 rounded p-1 text-slate-300 hover:bg-white/10 disabled:opacity-50"
                                    >
                                        <X size={12} />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>

                <Button
                    disabled={actionLoading || uploadingResultFiles || !confNotes.trim()}
                    onClick={newWorkflow
                        ? handleCoEngineerSubmitResult
                        : () => handleStatusUpdate("CONFIRMED", { confirmationNotes: confNotes })}
                    className="w-full h-9 bg-blue-600 hover:bg-blue-500 text-white font-black rounded-lg uppercase tracking-widest transition-all group shadow-lg shadow-blue-600/20 text-[9px]"
                >
                    {actionLoading
                        ? <Loader2 className="animate-spin size-3.5" />
                        : newWorkflow ? "Submit Visit Result" : "Confirm Visit Complete"}
                </Button>
            </div>
        </div>
    )

    const getStatusInsight = () => {
        if (isCompleted) return {
            responsibility: "VISIT FINISHED",
            tip: isRequestor ? "The visit report is finalized. Thank you!" : "Record archived. No further action needed.",
            color: "text-emerald-500",
            bg: "bg-emerald-50",
            border: "border-emerald-100",
            iconBg: "bg-emerald-500",
            label: "System Status"
        };
        
        if (isOverdue) return {
            responsibility: isStaff ? "YOUR ACTION" : "ENGINEERING MGMT",
            tip: isStaff ? "URGENT: This appointment is past its SLA limit!" : "We're sorry for the delay. We are expediting your visit.",
            color: "text-red-500",
            bg: "bg-red-50",
            border: "border-red-100",
            iconBg: "bg-red-500",
            label: isStaff ? "SLA Breach" : "Delay Alert"
        };

        if (isPending) return {
            responsibility: isStaff ? "YOUR ACTION" : "ENGINEERING TEAM",
            tip: isStaff ? "Awaiting personnel assignment or site visit report." : "We're preparing the team for your site visit.",
            color: "text-blue-500",
            bg: "bg-blue-50",
            border: "border-blue-100",
            iconBg: "bg-blue-500",
            label: isStaff ? "Next Step" : "Current Phase"
        };

        if (isConfirmed) return {
            responsibility: isSales ? "YOUR ACTION" : "SALES MGMT",
            tip: isSales ? "Engineer has reported. Please review and finalize." : "Awaiting final manager approval of the report.",
            color: "text-blue-600",
            bg: "bg-blue-50",
            border: "border-blue-100",
            iconBg: "bg-blue-600",
            label: isSales ? "Final Review" : "Approval Phase"
        };

        return {
            responsibility: "SYSTEM",
            tip: "Synchronizing appointment data...",
            color: "text-slate-400",
            bg: "bg-slate-50",
            border: "border-slate-100",
            iconBg: "bg-slate-400",
            label: "Status"
        };
    };

    const insight = getStatusInsight();

    const protocolDisplay = protocolLabels.length > 0 
        ? protocolLabels.join(" + ").toUpperCase() 
        : (Array.isArray(data?.protocols) ? data.protocols.join(" + ").toUpperCase() : (data?.protocols?.toUpperCase() || "NOT_DEFINED"))
    const appointmentContacts = getAppointmentContacts(data)
    const engineerPicDisplay = resolveSiteVisitPicNames(data?.pic, siteVisitUsers)

    const formatBookingDate = (ts: any) => {
        if (!ts) return "UNSCHEDULED"
        const date = ts.toDate
            ? ts.toDate()
            : /^\d{4}-\d{2}-\d{2}$/.test(ts)
                ? new Date(`${ts}T00:00:00`)
                : new Date(ts)
        return date.toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric'
        }).toUpperCase()
    }

    const formatBookingDateRange = (appointment: any) => {
        const start = appointment?.siteVisitStartDate || appointment?.site_visit_start_date
        const end = appointment?.siteVisitEndDate || appointment?.site_visit_end_date
        if (start && end && start !== end) {
            return `${formatBookingDate(start)} - ${formatBookingDate(end)}`
        }
        return start || end ? formatBookingDate(start || end) : "—"
    }

    const calendarStartDate = selectedCalendarDates[0] ||
        parseCalendarDate(data?.siteVisitStartDate || data?.site_visit_start_date)
    const selectedAssignmentDateLabel = selectedAppointmentDates.length === 0
        ? "Select one or more dates"
        : formatDateSelection(selectedAppointmentDates, formatBookingDate)

    return (
        <SidebarProvider defaultOpen={false}>
            <AppSidebar userId={userContext.id} />
            <SidebarInset className="bg-[#F8FAFC] pb-24 md:pb-0 relative flex flex-col min-h-screen">

                {/* --- STICKY HEADER SECTION --- */}
                <PageHeader
                    title={`REF: ${data?.siteVisitNo || id.slice(-8).toUpperCase()}`}
                    version="V2.8-STABLE"
                    showBackButton={true}
                    trigger={<SidebarTrigger className="mr-2" />}
                    actions={
                        <div className="flex items-center gap-1.5">
                            {!isCompleted && !isCancelled && (
                                <div className={cn(
                                    "flex items-center gap-1.5 px-1.5 py-0.5 rounded-lg border transition-all shrink-0",
                                    isOverdue ? "bg-red-50 border-red-100" : "bg-white border-slate-200"
                                )}>
                                    <div className="flex flex-col items-end border-r pr-1.5 border-slate-100">
                                        <span className={cn(
                                            "text-[5px] font-black uppercase tracking-widest leading-none",
                                            isOverdue ? "text-red-500" : "text-slate-400"
                                        )}>SLA</span>
                                        <span className={cn(
                                            "text-[6px] font-bold uppercase mt-0.5",
                                            isOverdue ? "text-red-600" : "text-slate-500"
                                        )}>
                                            {isPending ? "Visit" : "Appr"}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-1">
                                        <Timer size={9} className={cn("shrink-0", isOverdue ? "text-red-500" : "text-blue-500")} />
                                        <span className={cn(
                                            "text-[9px] font-mono font-black tabular-nums leading-none",
                                            isOverdue ? "text-red-600" : "text-slate-900"
                                        )}>
                                            {countdown}
                                        </span>
                                    </div>
                                </div>
                            )}
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                    navigator.clipboard.writeText(id.toUpperCase())
                                    toast.success("Reference ID copied")
                                }}
                                className="h-6.5 px-2 rounded-lg border-slate-200 text-slate-500 hover:text-blue-600 transition-all text-[7px] font-bold uppercase tracking-widest gap-1 bg-white"
                            >
                                <Copy size={8} />
                                <span className="hidden sm:inline">Copy ID</span>
                            </Button>
                        </div>
                    }
                />

                <main className="flex-1 w-full max-w-7xl mx-auto p-1.5 md:p-2.5 space-y-1.5">

                    {/* --- EXTREME HUD: STATUS, PROGRESS & TIMER --- */}
                    <div className="bg-white border border-slate-200/50 rounded-xl p-1.5 shadow-sm flex flex-col md:flex-row items-stretch md:items-center gap-3">
                        {/* Status Section */}
                        <div className="flex items-center gap-2.5 pr-3 md:border-r border-slate-100 shrink-0">
                            <div className={cn(
                                "size-8 rounded-lg flex items-center justify-center text-white shadow-lg shadow-blue-500/10",
                                isCancelled ? "bg-red-500" : isCompleted ? "bg-emerald-500" : isConfirmed ? "bg-blue-500" : "bg-amber-500"
                            )}>
                                {isCancelled ? <XCircle size={16} /> : isCompleted ? <CheckCircle2 size={16} /> : isConfirmed ? <Clock size={16} /> : <Activity size={16} />}
                            </div>
                            <div className="flex flex-col">
                                <span className="max-w-64 text-[10px] font-black uppercase tracking-tight text-slate-900 leading-tight mb-0.5">{storedStatus}</span>
                                {storedStatus !== status && (
                                    <span className="text-[8px] font-semibold text-slate-500">Workflow stage: {status}</span>
                                )}
                                {isCancelled ? (
                                    <span className="text-[8px] font-bold text-red-600">Workflow stopped</span>
                                ) : <div className="flex items-center gap-1">
                                    <Timer size={8} className={cn(isOverdue ? "text-red-500" : "text-blue-500")} />
                                    <span className={cn("text-[8px] font-mono font-black tabular-nums", isOverdue ? "text-red-600" : "text-slate-600")}>{countdown}</span>
                                </div>}
                            </div>
                        </div>

                        {/* Integrated Progress Stepper */}
                        {!newWorkflow && (
                            <div className="flex-1 flex items-center px-2 relative">
                                <div className="absolute top-1/2 left-0 w-full h-0.5 bg-slate-50 -translate-y-1/2 z-0" />
                                <div
                                    className="absolute top-1/2 left-0 h-0.5 bg-blue-500 -translate-y-1/2 z-0 transition-all duration-1000"
                                    style={{ width: isCompleted ? '100%' : isConfirmed ? '50%' : '0%' }}
                                />
                                <div className="flex items-center justify-between w-full relative z-10">
                                    <MiniStep active={true} completed={!isPending} label="Pending" />
                                    <MiniStep active={isConfirmed || isCompleted} completed={isCompleted} label="Completed" />
                                    <MiniStep active={isCompleted} completed={isCompleted} label="Acknowledged" />
                                </div>
                            </div>
                        )}

                        {/* Ball in Court Section (Personalized) */}
                        <div className="hidden lg:flex items-center gap-2 px-3 border-l border-slate-100 shrink-0">
                          <div className="flex flex-col items-end">
                            <span className="text-[6px] font-black uppercase text-slate-400 tracking-widest leading-none mb-0.5">{insight.label}</span>
                            <span className={cn("text-[9px] font-black leading-none uppercase", insight.color)}>{insight.responsibility}</span>
                          </div>
                          <div className={cn("size-7 rounded-lg flex items-center justify-center", insight.bg)}>
                            <User size={12} className={insight.color} />
                          </div>
                        </div>

                        {/* Action Tip Section (Personalized) */}
                        <div className="hidden xl:flex items-center gap-2 px-3 border-l border-slate-100 shrink-0 max-w-[180px]">
                          <p className="text-[8px] font-bold text-slate-500 italic leading-tight uppercase">
                            Tip: {insight.tip}
                          </p>
                        </div>

                        {/* Quick Metrics */}
                        <div className="flex items-center gap-2 pl-3 md:border-l border-slate-100 shrink-0">
                            <div className="flex flex-col items-end">
                                <span className="text-[6px] font-black uppercase text-slate-400 tracking-widest leading-none mb-0.5">Elapsed</span>
                                <span className="text-[10px] font-black text-slate-900 leading-none">{timeElapsed}</span>
                            </div>
                            <div className="size-7 rounded-lg bg-slate-50 flex items-center justify-center text-slate-400">
                                <History size={12} />
                            </div>
                        </div>
                    </div>

                    {/* Smart Status Insight (Mobile Personalized Card) */}
                    <div className={cn("lg:hidden rounded-xl p-3 border shadow-sm shrink-0 flex items-center justify-between gap-3", insight.bg, insight.border)}>
                      <div className="flex items-center gap-2.5">
                        <div className={cn("size-8 rounded-lg flex items-center justify-center text-white", insight.iconBg)}>
                          <User size={16} />
                        </div>
                        <div className="flex flex-col">
                          <span className="text-[7px] font-black uppercase tracking-widest text-slate-400 leading-none mb-1">{insight.label}</span>
                          <span className={cn("text-[11px] font-black leading-none uppercase", insight.color)}>{insight.responsibility}</span>
                        </div>
                      </div>
                      <div className="flex-1 max-w-[160px] text-right">
                        <p className={cn("text-[8px] font-bold italic uppercase leading-tight", insight.color)}>
                          {insight.tip}
                        </p>
                      </div>
                    </div>

                    {/* --- COMPACT HUD PASS 2 --- */}
                    <section className="grid grid-cols-2 lg:grid-cols-5 gap-1.5">
                        <CompactStat label="SERVICE" value={protocolDisplay} icon={ShieldAlert} />
                        <CompactStat label="CLIENT" value={data?.client} icon={Building2} />
                        <CompactStat label="REQUESTOR" value={submitterName || data?.requestorName || "UNSPECIFIED"} icon={Fingerprint} />
                        {canAssignPersonnel && (
                            <CompactStat label="ENGINEER" value={engineerPicDisplay} icon={User} color={!data?.pic || data?.pic === "UNASSIGNED" ? "text-slate-400" : "text-blue-600"} />
                        )}
                        <CompactStat label="REF ID" value={data?.siteVisitNo || id.slice(-8).toUpperCase()} icon={Terminal} />
                    </section>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-1.5 md:gap-2">

                        {/* --- LEFT COLUMN: ACTION CENTER --- */}
                        <div className="lg:col-span-4 space-y-1.5 order-2 lg:order-1">
                            <div className="bg-white border border-slate-200 p-3 rounded-xl shadow-sm">
                                <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
                                    <div className="size-7 bg-blue-50 rounded-lg flex items-center justify-center text-blue-600">
                                        <Calendar size={14} />
                                    </div>
                                    <div>
                                        <h3 className="text-[9px] font-black uppercase text-slate-900 tracking-tight leading-none">Assignment Calendar</h3>
                                        <p className="text-[6px] font-bold text-slate-400 uppercase tracking-widest mt-0.5">Choose individual dates or a range for this assignment</p>
                                    </div>
                                </div>
                                <div role="group" aria-label="Assignment date selection mode" className="mt-2 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
                                    <button
                                        type="button"
                                        disabled={!canEditAssignmentDates}
                                        aria-pressed={assignmentDateMode === "multiple"}
                                        onClick={() => {
                                            setAssignmentDateMode("multiple")
                                        }}
                                        className={cn(
                                            "h-7 rounded-md text-[8px] font-bold uppercase transition-colors",
                                            assignmentDateMode === "multiple" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
                                        )}
                                    >
                                        Date picker
                                    </button>
                                    <button
                                        type="button"
                                        disabled={!canEditAssignmentDates}
                                        aria-pressed={assignmentDateMode === "range"}
                                        onClick={() => {
                                            setAssignmentDateMode("range")
                                            setSelectedAppointmentDates(expandCalendarRange(selectedVisitRange))
                                        }}
                                        className={cn(
                                            "h-7 rounded-md text-[8px] font-bold uppercase transition-colors",
                                            assignmentDateMode === "range" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
                                        )}
                                    >
                                        Date range
                                    </button>
                                </div>
                                {assignmentDateMode === "multiple" ? (
                                    <DateCalendar
                                        mode="multiple"
                                        selected={selectedCalendarDates}
                                        disabled={!canEditAssignmentDates}
                                        defaultMonth={calendarStartDate || new Date()}
                                        numberOfMonths={1}
                                        onSelect={(dates) => {
                                            setSelectedAppointmentDates(
                                                Array.from(new Set((dates || []).map(localDateValue))).sort()
                                            )
                                        }}
                                        classNames={{
                                            disabled: "opacity-100 text-slate-500",
                                            day_button: "disabled:opacity-100",
                                        }}
                                        className="mx-auto p-1 [--cell-size:2rem]"
                                    />
                                ) : (
                                    <DateCalendar
                                        mode="range"
                                        selected={selectedVisitRange}
                                        disabled={!canEditAssignmentDates}
                                        defaultMonth={calendarStartDate || new Date()}
                                        numberOfMonths={1}
                                        onSelect={(range) => {
                                            setSelectedAppointmentDates(expandCalendarRange(range))
                                        }}
                                        classNames={{
                                            disabled: "opacity-100 text-slate-500",
                                            day_button: "disabled:opacity-100",
                                        }}
                                        className="mx-auto p-1 [--cell-size:2rem]"
                                    />
                                )}
                                <p className="text-center text-[10px] text-slate-600">{selectedAssignmentDateLabel}</p>
                            </div>
                            <div className="relative">
                                {newWorkflow && !revisionPending && status === "PENDING" && isRequestor &&
                                    siteVisitRevision?.decision === "ACCEPTED" && (
                                        <Button
                                            disabled={actionLoading}
                                            onClick={() => handleStatusUpdate("SITE VISIT FORWARD TO TSM")}
                                            className="mb-2 w-full bg-blue-700 text-white hover:bg-blue-800"
                                        >
                                            Resubmit to TSM
                                        </Button>
                                    )}
                                {newWorkflow && !revisionPending && hasSiteVisitAccess && isTsmUser && status === "SITE VISIT FORWARD TO TSM" && (
                                    <Button
                                        disabled={actionLoading}
                                        onClick={() => handleStatusUpdate("SITE VISIT FORWARD TO SALES HEAD")}
                                        className="mb-2 w-full bg-blue-700 text-white hover:bg-blue-800"
                                    >
                                        Forward to Sales Head
                                    </Button>
                                )}
                                {newWorkflow && !revisionPending && hasSiteVisitAccess && isSalesManagerUser && status === "SITE VISIT FORWARD TO SALES HEAD" && (
                                    <Button
                                        disabled={actionLoading}
                                        onClick={() => handleStatusUpdate("SITE VISIT FORWARD TO ENGINEERING MANAGER")}
                                        className="mb-2 w-full bg-blue-700 text-white hover:bg-blue-800"
                                    >
                                        Forward to Engineering Manager
                                    </Button>
                                )}
                                {newWorkflow && !revisionPending && hasSiteVisitAccess &&
                                    (isEngineeringManagerUser || userDeptUpper === "SALES") &&
                                    resultProgress.hasAnyResult && (
                                        <Button
                                            variant="outline"
                                            onClick={() => setIsResultsDialogOpen(true)}
                                            className="mb-2 w-full border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100"
                                        >
                                            <Eye className="mr-2 size-4" />
                                            View Co-Engineer Results ({resultProgress.submittedCount}/{resultProgress.totalAssigned})
                                        </Button>
                                    )}
                                {newWorkflow && !revisionPending && hasSiteVisitAccess && isEngineeringManagerUser &&
                                    (status === "SITE VISIT RESULT ACKNOWLEDGED BY ENGINEERING LEADER" ||
                                        isEngineeringManagerReviewStage ||
                                        status === "SITE VISIT RESULT ACKNOWLEDGED BY ENGINEERING MANAGER") &&
                                    resultProgress.allSubmitted && (
                                        <Button
                                            disabled={actionLoading}
                                            onClick={() => handleStatusUpdate("SITE VISIT RESULT FORWARD TO SALES")}
                                            className="mb-2 w-full bg-emerald-700 text-white hover:bg-emerald-800"
                                        >
                                            SITE VISIT RESULT FORWARD TO SALES
                                        </Button>
                                    )}

                                {((newWorkflow && (
                                    canAssignNewWorkflowPersonnel ||
                                    canSubmitNewWorkflowResult ||
                                    canReviewNewWorkflowResults ||
                                    (!revisionPending && isAssignedCoEngineer && isCoEngineerCollectionStage)
                                )) ||
                                    (!newWorkflow && canAssignPersonnel && isPending)) && (
                                    <div className="space-y-1.5">
                                        {canAssignNewWorkflowPersonnel || (!newWorkflow && !hasAssignedPersonnel) ? (
                                            <>
                                            <div className="bg-white border border-slate-200 p-3 rounded-xl shadow-sm space-y-3">
                                                <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
                                                    <div className="size-7 bg-amber-50 rounded-lg flex items-center justify-center text-amber-600">
                                                        <User size={14} />
                                                    </div>
                                                    <div>
                                                        <h3 className="text-[9px] font-black uppercase text-slate-900 tracking-tight leading-none">Assign Personnel</h3>
                                                        <p className="text-[6px] font-bold text-slate-400 uppercase tracking-widest mt-0.5">Engineering Deployment</p>
                                                    </div>
                                                </div>
                                                
                                                <div className="space-y-2">
                                                    <label className="text-[7px] font-black text-slate-400 uppercase tracking-widest ml-1">Select PIC(s)*</label>
                                                    <div className="grid grid-cols-1 gap-1 max-h-[120px] overflow-y-auto pr-1 scrollbar-hide">
                                                        {availablePics.length === 0 ? (
                                                            <p className="text-[8px] text-slate-400">No eligible active Engineering users were found.</p>
                                                        ) : availablePics.map((pic) => {
                                                            const isChecked = selectedAssignees.includes(pic.referenceId);
                                                            return (
                                                                <button 
                                                                    key={pic.referenceId}
                                                                    onClick={() => {
                                                                        if (isChecked) setSelectedAssignees(prev => prev.filter(p => p !== pic.referenceId));
                                                                        else setSelectedAssignees(prev => [...prev, pic.referenceId]);
                                                                    }}
                                                                    className={cn(
                                                                        "flex items-center justify-between w-full px-3 h-8 rounded-lg border transition-all text-left",
                                                                        isChecked
                                                                            ? "bg-blue-50 border-blue-200 text-blue-700 shadow-sm"
                                                                            : "bg-slate-50 border-slate-100 text-slate-500 hover:border-slate-200"
                                                                    )}
                                                                >
                                                                    <span className="text-[9px] font-black uppercase">{pic.name}</span>
                                                                    {isChecked ? <CheckCircle2 size={12} /> : <div className="size-3 rounded-full border-2 border-slate-200" />}
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                </div>

                                                <Button
                                                    disabled={
                                                        actionLoading ||
                                                        selectedAssignees.length === 0 ||
                                                        selectedAppointmentDates.length === 0
                                                    }
                                                    onClick={() => handleStatusUpdate(
                                                        newWorkflow && status === "SITE VISIT FORWARD TO ENGINEERING MANAGER"
                                                            ? "SITE VISIT FORWARD TO CO-ENGINEERS"
                                                            : newWorkflow ? status : "PENDING",
                                                        {
                                                        pic: selectedAssignees.join(", "),
                                                        appointment_dates: selectedAppointmentDates,
                                                        },
                                                    )}
                                                    className="w-full h-9 bg-zinc-900 hover:bg-zinc-800 text-white font-black rounded-lg uppercase tracking-widest transition-all text-[9px]"
                                                >
                                                    {actionLoading ? <Loader2 className="animate-spin size-3.5" /> : `Confirm ${selectedAssignees.length > 1 ? 'Multiple' : 'Assignment'}`}
                                                </Button>
                                            </div>
                                            {canSubmitNewWorkflowResult && visitConfirmationPanel}
                                            </>
                                        ) : canReviewNewWorkflowResults ? (
                                            <div className="space-y-3 rounded-xl border border-violet-100 bg-violet-50 p-3">
                                                <div>
                                                    <h3 className="text-xs font-black uppercase text-violet-900">
                                                        Co-Engineer Results ({resultProgress.submittedCount}/{resultProgress.totalAssigned})
                                                    </h3>
                                                    <div className="mt-2 space-y-2">
                                                        {resultProgress.reports.map((report) => (
                                                            <div key={report.referenceId} className="rounded-lg border border-violet-100 bg-white p-2">
                                                                <p className="text-[10px] font-bold text-violet-900">Co-Engineer Result</p>
                                                                <p className="mt-1 whitespace-pre-wrap text-xs text-slate-700">{report.notes}</p>
                                                                <SiteVisitResultAttachmentLinks attachments={report.attachments} />
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                                {resultProgress.allSubmitted ? (
                                                    <Button
                                                        disabled={actionLoading}
                                                        onClick={() => handleStatusUpdate("SITE VISIT RESULT ACKNOWLEDGED BY ENGINEERING LEADER")}
                                                        className="w-full bg-violet-700 text-white hover:bg-violet-800"
                                                    >
                                                        Approve All Results
                                                    </Button>
                                                ) : (
                                                    <p className="text-xs font-semibold text-violet-800">
                                                        Waiting for the remaining assigned co-engineers before approval.
                                                    </p>
                                                )}
                                            </div>
                                        ) : canSubmitNewWorkflowResult ? visitConfirmationPanel : (
                                            <div className="space-y-2 rounded-xl border border-sky-100 bg-sky-50 p-3">
                                                <h3 className="text-xs font-black uppercase text-sky-900">
                                                    Result Submitted ({resultProgress.submittedCount}/{resultProgress.totalAssigned})
                                                </h3>
                                                <p className="text-xs text-slate-600">
                                                    {resultProgress.allSubmitted
                                                        ? canManagerBypassLeaderApproval
                                                            ? "All results are in. Bypass Leader approval or send the results to the Engineering Leader."
                                                            : "All assigned engineers submitted. Waiting for Engineering Leader approval."
                                                        : "Waiting for the other assigned engineers to submit their results."}
                                                </p>
                                                {resultProgress.reports
                                                    .filter((report) => report.referenceId.toUpperCase() === userContext.refId.toUpperCase())
                                                    .map((report) => (
                                                        <div key={report.referenceId} className="rounded-lg border border-sky-100 bg-white p-2">
                                                            <p className="text-[10px] font-bold text-sky-900">Your visit result</p>
                                                            <p className="mt-1 whitespace-pre-wrap text-xs text-slate-700">{report.notes}</p>
                                                            <SiteVisitResultAttachmentLinks attachments={report.attachments} />
                                                        </div>
                                                    ))}
                                                {canManagerBypassLeaderApproval && (
                                                    <div className="space-y-2">
                                                        <Button
                                                            disabled={actionLoading}
                                                            onClick={() => handleStatusUpdate("SITE VISIT RESULT FORWARD TO SALES")}
                                                            className="w-full bg-cyan-700 text-white hover:bg-cyan-800"
                                                        >
                                                            Bypass Leader Approval & Forward to Sales
                                                        </Button>
                                                        <Button
                                                            variant="outline"
                                                            disabled={actionLoading}
                                                            onClick={() => handleStatusUpdate("SITE VISIT RESULT FORWARD TO ENGINEERING LEADER")}
                                                            className="w-full border-violet-200 text-violet-800 hover:bg-violet-50"
                                                        >
                                                            Send to Engineering Leader for Approval
                                                        </Button>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )}

                                {(canRequestRevision || revisionPending) && (
                                    <div className="space-y-2 rounded-xl border border-amber-100 bg-amber-50/70 p-3">
                                        {revisionPending && siteVisitRevision ? (
                                            <>
                                                <div>
                                                    <h3 className="text-[9px] font-black uppercase tracking-widest text-amber-900">
                                                        Revision Requested
                                                    </h3>
                                                    <p className="mt-1 text-[8px] text-amber-800">
                                                        {siteVisitRevision.requested_by_name} requested a return to {siteVisitRevision.previous_status}.
                                                    </p>
                                                    <p className="mt-1 whitespace-pre-wrap text-[9px] text-slate-700">
                                                        {siteVisitRevision.reason}
                                                    </p>
                                                </div>
                                                {canDecideRevision ? (
                                                    <div className="flex gap-2">
                                                        <Button
                                                            disabled={actionLoading}
                                                            onClick={() => void handleRevisionDecision("DECLINED")}
                                                            variant="outline"
                                                            className="flex-1 border-slate-300 bg-white"
                                                        >
                                                            Decline
                                                        </Button>
                                                        <Button
                                                            disabled={actionLoading}
                                                            onClick={() => void handleRevisionDecision("ACCEPTED")}
                                                            className="flex-1 bg-amber-700 text-white hover:bg-amber-800"
                                                        >
                                                            Accept Revision
                                                        </Button>
                                                    </div>
                                                ) : (
                                                    <p className="text-[8px] font-semibold text-amber-800">
                                                        {siteVisitRevision.current_status === "SITE VISIT FORWARD TO TSM"
                                                            ? "Waiting for the assigned TSM to accept or decline. Workflow actions are paused."
                                                            : "Waiting for the current-stage owner to accept or decline. Workflow actions are paused."}
                                                    </p>
                                                )}
                                            </>
                                        ) : (
                                            <>
                                                {siteVisitRevision?.decision === "DECLINED" &&
                                                    siteVisitRevision.current_status === status && (
                                                        <p className="text-[8px] font-semibold text-amber-800">
                                                            Revision declined. The current workflow stage is unchanged.
                                                        </p>
                                                    )}
                                                <Button
                                                    variant="outline"
                                                    disabled={actionLoading}
                                                    onClick={() => setRevisionDialogOpen(true)}
                                                    className="w-full border-amber-200 bg-white text-amber-900 hover:bg-amber-100"
                                                >
                                                    Request Revision
                                                </Button>
                                            </>
                                        )}
                                    </div>
                                )}

                                <Dialog
                                    open={revisionDialogOpen}
                                    onOpenChange={(open) => {
                                        setRevisionDialogOpen(open)
                                        if (!open) setRevisionReason("")
                                    }}
                                >
                                    <DialogContent>
                                        <DialogHeader>
                                            <DialogTitle>Are you sure you want to request a revision?</DialogTitle>
                                            <DialogDescription>
                                                Add revision remarks. The assigned reviewer can accept or decline, and the current status will stay in place until they decide.
                                            </DialogDescription>
                                        </DialogHeader>
                                        <p className="text-sm text-slate-600">
                                            If accepted, this visit returns to the preceding workflow stage recorded in its history.
                                        </p>
                                        <Textarea
                                            aria-label="Revision remarks"
                                            value={revisionReason}
                                            onChange={(event) => setRevisionReason(event.target.value)}
                                            placeholder="Enter revision remarks..."
                                            className="min-h-24"
                                        />
                                        <div className="flex justify-end gap-2">
                                            <Button
                                                variant="outline"
                                                onClick={() => setRevisionDialogOpen(false)}
                                            >
                                                No, Keep Current Stage
                                            </Button>
                                            <Button
                                                disabled={actionLoading || !revisionReason.trim()}
                                                onClick={() => void handleRequestRevision()}
                                                className="bg-amber-700 text-white hover:bg-amber-800"
                                            >
                                                Yes, Request Revision
                                            </Button>
                                        </div>
                                    </DialogContent>
                                </Dialog>

                                {canCancelSiteVisit && (
                                    <div className="bg-white border border-red-100 p-3 rounded-xl shadow-sm">
                                        <button
                                            onClick={() => setCancelDialogOpen(true)}
                                            className="w-full flex items-center justify-center gap-2 py-2 text-red-600 hover:text-red-700 hover:bg-red-50 rounded-lg transition-all"
                                        >
                                            <XCircle size={14} />
                                            <span className="text-[9px] font-black uppercase tracking-widest">Cancel Site Visit</span>
                                        </button>
                                        <AlertDialog
                                            open={cancelDialogOpen}
                                            onOpenChange={(open) => {
                                                setCancelDialogOpen(open)
                                                if (!open) setCancelReason("")
                                            }}
                                        >
                                            <AlertDialogContent>
                                                <AlertDialogHeader>
                                                    <AlertDialogTitle>Are you sure you want to cancel this Site Visit?</AlertDialogTitle>
                                                    <AlertDialogDescription>
                                                        This will stop the workflow for this appointment and cannot be undone.
                                                    </AlertDialogDescription>
                                                </AlertDialogHeader>
                                                <Textarea
                                                    aria-label="Reason for cancelling this Site Visit"
                                                    value={cancelReason}
                                                    onChange={(event) => setCancelReason(event.target.value)}
                                                    placeholder="Enter reason for cancellation..."
                                                    className="min-h-24"
                                                />
                                                <AlertDialogFooter>
                                                    <AlertDialogCancel onClick={() => setCancelReason("")}>
                                                        No, keep the Site Visit
                                                    </AlertDialogCancel>
                                                    <AlertDialogAction
                                                        disabled={actionLoading || !cancelReason.trim()}
                                                        onClick={(event) => {
                                                            event.preventDefault()
                                                            void handleCancel()
                                                        }}
                                                        className="bg-red-600 text-white hover:bg-red-700"
                                                    >
                                                        {actionLoading ? <Loader2 className="size-4 animate-spin" /> : "Yes, cancel Site Visit"}
                                                    </AlertDialogAction>
                                                </AlertDialogFooter>
                                            </AlertDialogContent>
                                        </AlertDialog>
                                    </div>
                                )}

                                {canAcknowledge && isConfirmed && (
                                    <div className="bg-white border border-slate-200/50 p-3 rounded-xl shadow-sm flex flex-col gap-2">
                                        <div className="flex items-center gap-2.5 w-full border-b border-slate-100 pb-2">
                                            <div className="size-8 rounded-lg bg-blue-600 flex items-center justify-center text-white shadow-md">
                                                <ShieldCheck size={16} />
                                            </div>
                                            <div className="text-left">
                                                <h4 className="text-[9px] font-black uppercase text-slate-900 tracking-tight leading-none mb-0.5">Manager Review</h4>
                                                <p className="text-[6px] text-slate-400 font-bold uppercase tracking-widest leading-none">Approval Pending</p>
                                            </div>
                                        </div>

                                        <div className="relative p-2.5 bg-slate-50 rounded-lg border border-slate-100">
                                            <div className="absolute top-0 left-2 -translate-y-1/2 px-1.5 py-0.5 bg-white rounded-full text-[5px] font-black text-slate-400 uppercase tracking-widest border border-slate-100">Engineer Report</div>
                                            <p className="text-[11px] leading-relaxed text-slate-700 font-medium italic">"{data.confirmationNotes}"</p>
                                        </div>

                                        <Button
                                            disabled={actionLoading}
                                            onClick={() => handleStatusUpdate("COMPLETED")}
                                            className="w-full bg-slate-900 hover:bg-slate-800 text-white font-black rounded-lg h-9 uppercase tracking-widest transition-all shadow-md text-[9px]"
                                        >
                                            {actionLoading ? <Loader2 className="animate-spin size-3.5" /> : "Approve & Finalize"}
                                        </Button>
                                    </div>
                                )}

                                {((isEngineering && (isConfirmed || isCompleted)) || (isSales && isPending) || (isSales && isCompleted)) && (
                                    <div className="bg-white border border-slate-200/50 p-4 rounded-xl flex flex-col items-center text-center overflow-hidden shadow-sm">
                                        <div className={cn(
                                            "size-10 rounded-lg border flex items-center justify-center mb-2 transition-all",
                                            isCompleted ? "bg-emerald-50 border-emerald-100 text-emerald-600" : "bg-slate-50 border-slate-100 text-slate-300"
                                        )}>
                                            {isCompleted ? <CheckCircle2 size={20} /> : <Clock size={20} className="animate-pulse" />}
                                        </div>
                                        <div className="space-y-0.5">
                                            <h4 className="text-[9px] font-black uppercase text-slate-900 tracking-widest">
                                                {isCompleted ? "Visit Finalized" : "Work in Progress"}
                                            </h4>
                                            <p className="text-[7px] font-medium text-slate-500 uppercase tracking-wide leading-tight max-w-[160px]">
                                                {isCompleted
                                                    ? "Record archived and available for reporting."
                                                    : isEngineering
                                                        ? "Report submitted. Awaiting manager approval."
                                                        : "The engineer is currently handling the visit."}
                                            </p>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* ACTIVITY - MORE COMPACT PASS 2 */}
                            <div className="bg-white border border-slate-200/50 rounded-xl shadow-sm overflow-hidden">
                                <div className="bg-slate-50/50 px-2.5 py-1.5 border-b border-slate-100 flex justify-between items-center">
                                    <h3 className="text-[7px] font-bold uppercase tracking-widest flex items-center gap-1 text-slate-500">
                                        <History size={9} />
                                        Activity
                                    </h3>
                                    {isCompleted && (
                                        <button 
                                            className="text-[7px] font-black uppercase tracking-widest text-blue-600 hover:text-blue-700"
                                            onClick={() => window.print()}
                                        >
                                            <Download size={8} className="inline mr-0.5" /> Print
                                        </button>
                                    )}
                                </div>
                                <div className="p-2.5 pb-0.5 space-y-0">
                                    {isCancelled ? (
                                        <div className="rounded-lg border border-red-100 bg-red-50 p-2.5">
                                            <p className="text-[8px] font-black uppercase tracking-widest text-red-700">
                                                Site Visit Cancelled
                                            </p>
                                            <p className="mt-1 whitespace-pre-wrap text-[9px] text-red-800">
                                                {String(data?.cancelReason || data?.cancel_reason || "This workflow was stopped.")}
                                            </p>
                                        </div>
                                    ) : newWorkflow ? (
                                        NEW_SITE_VISIT_WORKFLOW_STEPS.map((step, index) => {
                                            const completed = newWorkflowStep >= 0 && index < newWorkflowStep
                                            const active = index === newWorkflowStep
                                            return (
                                                <TimelineItem
                                                    key={`${step}-${index}`}
                                                    label={newWorkflowStepLabels[index]}
                                                    status={completed ? "done" : active ? "current" : "pending"}
                                                    desc={step.replace("SITE VISIT ", "").toLowerCase()}
                                                    dept={active ? userContext.dept : undefined}
                                                    isLast={index === NEW_SITE_VISIT_WORKFLOW_STEPS.length - 1}
                                                />
                                            )
                                        })
                                    ) : (
                                        <>
                                            <TimelineItem label="Created" time={data?.createdAt} status="done" desc="Pending Request submitted" />
                                            <TimelineItem
                                                label="In Progress"
                                                time={data?.confirmedAt}
                                                status={isConfirmed ? "current" : isCompleted ? "done" : "pending"}
                                                desc={isConfirmed ? "Request Completed - awaiting approval" : "Engineer to submit report"}
                                                dept={isConfirmed ? "SALES MGMT" : isPending ? "ENGINEERING" : undefined}
                                            />
                                            <TimelineItem
                                                label="Acknowledged"
                                                time={data?.completedAt}
                                                status={isCompleted ? "done" : "pending"}
                                                desc="Request Acknowledge - completed"
                                                isLast
                                            />
                                        </>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* --- RIGHT COLUMN: DENSE VISIT DETAILS --- */}
                        <div className="lg:col-span-8 space-y-1.5 order-1 lg:order-2">
                            <div className="bg-white border border-slate-200/50 rounded-xl shadow-sm overflow-hidden">
                                <div className="bg-slate-900 px-3 py-2 flex justify-between items-center relative overflow-hidden group">
                                    <div className="flex items-center gap-2 relative z-10">
                                        <div className="p-1 bg-blue-500 rounded text-white">
                                            <FileText size={12} />
                                        </div>
                                        <div>
                                            <h3 className="text-[9px] font-black text-white tracking-widest uppercase leading-none mb-0.5">Visit Details</h3>
                                            <p className="text-[6px] font-bold text-blue-400 uppercase tracking-widest leading-none">Service Information</p>
                                        </div>
                                    </div>
                                    <button 
                                        onClick={() => setIsDetailsCollapsed(!isDetailsCollapsed)}
                                        className="relative z-10 p-1 hover:bg-white/10 rounded text-white transition-all"
                                    >
                                        <ChevronLeft size={10} className={cn("transition-transform duration-300", isDetailsCollapsed ? "-rotate-90" : "rotate-90")} />
                                    </button>
                                </div>

                                {!isDetailsCollapsed && (
                                    <div className="divide-y divide-slate-50 animate-in slide-in-from-top-2 duration-200">
                                        <div className="p-3 md:p-4 bg-slate-50/10">
                                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-4">
                                                <ManifestItem label="Target Visit Date" value={formatBookingDateRange(data)} icon={Calendar} isHighlight />
                                                <SupportCategoryList
                                                    labels={protocolLabels.length > 0 ? protocolLabels : protocolDisplay.split(" + ")}
                                                />
                                                {canAssignPersonnel && (
                                                    <ManifestItem label="Engineer PIC" value={engineerPicDisplay} icon={User} />
                                                )}
                                            </div>
                                        </div>

                                        <div className="p-3 md:p-4">
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-6">
                                                <div className="space-y-3">
                                                    <ManifestItem label="Client / Company" value={data.client} icon={Building2} canCopy />
                                                    <div className="space-y-2 pl-3 border-l border-slate-100">
                                                        <div className="flex items-center gap-1.5">
                                                            <MessageSquare size={10} className="text-slate-400" />
                                                            <span className="text-[8px] font-bold text-slate-400 uppercase tracking-widest">Account Contacts</span>
                                                        </div>
                                                        {appointmentContacts.length > 0 ? (
                                                            <div className="space-y-2">
                                                                {appointmentContacts.map((contact, index) => (
                                                                    <div key={`${contact.name}-${contact.email}-${index}`} className="rounded-lg border border-slate-100 bg-slate-50/50 p-2">
                                                                        <div className="flex flex-wrap items-baseline gap-x-1.5">
                                                                            <span className="text-[11px] font-bold text-slate-700">{contact.name || "Unnamed contact"}</span>
                                                                            {contact.designation && <span className="text-[9px] text-slate-500">{contact.designation}</span>}
                                                                        </div>
                                                                        <div className="mt-1 grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-0.5">
                                                                            {contact.email && <span className="break-all text-[9px] text-slate-600">{contact.email}</span>}
                                                                            {contact.number && (
                                                                                <span className="inline-flex w-fit items-center gap-1 rounded-full border border-blue-100 bg-blue-50 px-2 py-0.5 text-[8px] font-semibold text-blue-700">
                                                                                    <Radio size={9} /> {contact.number}
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        ) : (
                                                            <span className="text-[12px] font-semibold text-slate-700">N/A</span>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className="space-y-3">
                                                    <ManifestItem label="Site Location" value={data.address} icon={MapPin} canCopy />
                                                    {data.landmark && (
                                                        <div className="pl-3 border-l border-slate-100">
                                                            <ManifestItem label="Landmark / Building" value={data.landmark} icon={Building2} />
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        </div>

                                        <div className="p-3 md:p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <ManifestItem label="Agenda / Purpose" value={data.agenda} icon={ClipboardList} isLongText />
                                            {data.notes && (
                                                <div className="rounded-xl border border-slate-100 bg-white p-3">
                                                    <div className="mb-2 flex items-center gap-2 text-[9px] font-black uppercase tracking-tight text-slate-900">
                                                        <Info size={12} /> Strategic Context / Notes
                                                    </div>
                                                    <div className="text-xs text-slate-700">
                                                        <SiteVisitNotesDisplay value={data.notes} />
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {/* DEPLOYMENT REQUIREMENTS (PPE, Personnel, Permits) */}
                                        {(data.ppe?.length > 0 || data.personnel?.length > 0 || data.permits?.length > 0) && (
                                            <div className="p-3 md:p-4 bg-slate-50/20 border-t border-slate-100">
                                                <div className="flex items-center gap-2 mb-3">
                                                    <div className="size-5 bg-blue-50 rounded flex items-center justify-center text-blue-600 border border-blue-100">
                                                        <ShieldCheck size={12} />
                                                    </div>
                                                    <span className="text-[9px] font-black uppercase text-slate-900 tracking-tight">Deployment Requirements</span>
                                                </div>
                                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                                    {data.personnel?.length > 0 && (
                                                        <RequirementList label="Required Personnel" items={data.personnel} icon={User} color="bg-blue-50 text-blue-700 border-blue-100" />
                                                    )}
                                                    {data.ppe?.length > 0 && (
                                                        <RequirementList label="Mandatory PPE" items={data.ppe} icon={ShieldAlert} color="bg-amber-50 text-amber-700 border-amber-100" />
                                                    )}
                                                    {data.permits?.length > 0 && (
                                                        <RequirementList label="Required Permits" items={data.permits} icon={FileText} color="bg-emerald-50 text-emerald-700 border-emerald-100" />
                                                    )}
                                                </div>
                                            </div>
                                        )}

                                        {data.fileUrl && (
                                            <div className="p-3 bg-slate-50/30 flex items-center justify-between gap-3">
                                                <div className="flex items-center gap-2">
                                                    <div className="p-1 bg-white border border-slate-200 rounded text-slate-400">
                                                        <Paperclip size={10} />
                                                    </div>
                                                    <div className="flex flex-col">
                                                        <span className="text-[8px] font-black uppercase text-slate-900 leading-none mb-0.5">Attachment</span>
                                                        <span className="text-[6px] text-slate-400 font-bold uppercase tracking-widest leading-none">Reference Doc</span>
                                                    </div>
                                                </div>
                                                <div className="flex gap-1.5">
                                                    <a href={data.fileUrl} target="_blank" rel="noopener noreferrer" className="h-7 px-2.5 inline-flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg hover:border-blue-500 transition-all text-[7px] font-black uppercase text-slate-600">
                                                        <ExternalLink size={9} /> View
                                                    </a>
                                                    <button onClick={() => handleDownload(data.fileUrl)} className="h-7 px-2.5 inline-flex items-center gap-1.5 bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-all text-[7px] font-black uppercase">
                                                        <Download size={9} /> Get File
                                                    </button>
                                                </div>
                                            </div>
                                        )}

                                        {(isConfirmed || isCompleted) && (
                                            <div className="p-3 bg-slate-900 text-white relative overflow-hidden">
                                                <div className="flex items-center gap-1.5 mb-1.5 relative z-10">
                                                    <div className="p-0.5 bg-blue-500/20 rounded text-blue-400">
                                                        <Cpu size={9} />
                                                    </div>
                                                    <span className="text-[8px] font-black uppercase tracking-widest">Engineer's Report</span>
                                                </div>
                                                <div className="relative pl-3 border-l-2 border-blue-500/30 z-10">
                                                    <p className="text-[11px] italic text-slate-300 leading-snug font-medium">
                                                        "{data.confirmationNotes}"
                                                    </p>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>

                            <div className="flex items-center justify-between gap-3">
                                <div className="flex items-center gap-2">
                                    <button onClick={() => router.back()} className="px-3 h-7 flex items-center justify-center gap-1.5 text-[7px] font-black text-slate-400 hover:text-blue-600 uppercase tracking-widest transition-all bg-white rounded-lg border border-slate-200 shadow-sm">
                                        <ChevronLeft size={9} /> Back
                                    </button>
                                    <SiteVisitVersionHistoryDialog
                                        appointmentId={id}
                                        siteVisitNo={data?.siteVisitNo || id.slice(-8).toUpperCase()}
                                        showPic={canAssignPersonnel}
                                        siteVisitUsers={siteVisitUsers}
                                    />
                                </div>
                                <div className="flex items-center gap-1.5">
                                    <span className="text-[6px] font-bold text-slate-300 uppercase tracking-widest">End of Record</span>
                                    <div className="size-1 bg-slate-200 rounded-full" />
                                </div>
                            </div>
                        </div>
                    </div>
                </main>

                <CollaborationHub
                    requestId={id}
                    spfNumber={data?.siteVisitNo || id}
                    collectionName="appointments"
                    messages={data?.messages || []}
                    currentUserId={userContext.id}
                    userName={userContext.name}
                    profilePicture={userContext.profilePicture}
                    userRole={userContext.role}
                    status={storedStatus}
                    title={data?.client || "dsiconnect"}
                />
                <Dialog open={isResultsDialogOpen} onOpenChange={setIsResultsDialogOpen}>
                    <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
                        <DialogHeader>
                            <DialogTitle>Co-Engineer Visit Results</DialogTitle>
                            <DialogDescription>
                                {resultProgress.submittedCount} of {resultProgress.totalAssigned} assigned engineers submitted results.
                            </DialogDescription>
                        </DialogHeader>
                        <div className="space-y-3">
                            {resultProgress.reports.map((report) => (
                                <article key={report.referenceId} className="rounded-lg border bg-slate-50 p-4">
                                    <h3 className="text-sm font-bold text-slate-900">Co-Engineer Result</h3>
                                    <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{report.notes}</p>
                                    <SiteVisitResultAttachmentLinks attachments={report.attachments} />
                                </article>
                            ))}
                            {resultProgress.legacyNotes && resultProgress.totalAssigned !== 1 && (
                                <article className="rounded-lg border bg-slate-50 p-4">
                                    <h3 className="text-sm font-bold text-slate-900">Previous visit confirmation</h3>
                                    <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{resultProgress.legacyNotes}</p>
                                </article>
                            )}
                        </div>
                    </DialogContent>
                </Dialog>
            </SidebarInset>
        </SidebarProvider>
    )
}

function RequirementList({ label, items, icon: Icon, color }: any) {
    return (
        <div className="space-y-1.5">
            <div className="flex items-center gap-1.5">
                <Icon size={10} className="text-slate-400" />
                <span className="text-[7px] font-bold text-slate-400 uppercase tracking-widest">{label}</span>
            </div>
            <div className="flex flex-wrap gap-1">
                {items.map((item: string, idx: number) => (
                    <Badge key={idx} variant="outline" className={cn("text-[7px] px-1.5 py-0 rounded-md border font-black uppercase tracking-tight", color)}>
                        {item}
                    </Badge>
                ))}
            </div>
        </div>
    )
}

function MiniStep({ active, completed, label }: any) {
    return (
        <div className="flex flex-col items-center gap-1 relative z-10">
            <div className={cn(
                "size-5 md:size-6 rounded-full flex items-center justify-center border-2 transition-all duration-500",
                completed ? "bg-blue-500 border-blue-500 text-white" : 
                active ? "bg-white border-blue-500 text-blue-600 ring-2 ring-blue-50" : 
                "bg-white border-slate-200 text-slate-300"
            )}>
                {completed ? <CheckCircle2 size={10} /> : <div className="size-1.5 bg-current rounded-full" />}
            </div>
            <span className={cn(
                "text-[7px] md:text-[8px] font-black uppercase tracking-tight",
                active ? "text-slate-900" : "text-slate-400"
            )}>{label}</span>
        </div>
    )
}

function CompactStat({ label, value, icon: Icon, color = "text-slate-900" }: any) {
    return (
        <div className="bg-white p-2.5 border border-slate-200/50 shadow-sm rounded-xl flex items-center gap-3 group hover:shadow-md transition-all">
            <div className="p-2 bg-slate-50 rounded-lg group-hover:bg-blue-50 group-hover:text-blue-500 transition-all text-slate-400 shrink-0">
                <Icon size={14} />
            </div>
            <div className="flex flex-col min-w-0">
                <span className="text-[8px] font-bold uppercase tracking-widest text-slate-400 leading-none mb-1">{label}</span>
                <span className={cn("text-[11px] font-black tracking-tight truncate leading-none", color)}>
                    {value || "N/A"}
                </span>
            </div>
        </div>
    )
}

function Step({ active, completed, icon: Icon, label, date }: any) {
    return (
        <div className="flex flex-col items-center gap-1.5 relative z-10">
            <div className={cn(
                "size-8 md:size-10 rounded-full flex items-center justify-center border-2 transition-all duration-500 shadow-sm",
                completed ? "bg-blue-500 border-blue-500 text-white" : 
                active ? "bg-white border-blue-500 text-blue-600 ring-4 ring-blue-50" : 
                "bg-white border-slate-200 text-slate-300"
            )}>
                {completed ? <CheckCircle2 size={16} /> : <Icon size={16} />}
            </div>
            <div className="flex flex-col items-center">
                <span className={cn(
                    "text-[9px] md:text-[10px] font-black uppercase tracking-tight",
                    active ? "text-slate-900" : "text-slate-400"
                )}>{label}</span>
                <span className="text-[7px] md:text-[8px] font-bold text-slate-400 uppercase tracking-widest">{date}</span>
            </div>
        </div>
    )
}

function TimelineItem({ label, time, status, desc, dept, isLast = false }: any) {
    const isActive = status === "done"
    const isCurrent = status === "current"
    
    // Format date and time
    const formatDateTime = (timestamp: any) => {
        if (!timestamp?.toDate) return "---"
        const date = timestamp.toDate()
        const dateStr = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
        const timeStr = date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })
        return `${dateStr} • ${timeStr}`
    }
    
    const formattedDateTime = formatDateTime(time)
    
    return (
        <div className="relative flex gap-3">
            {!isLast && <div className={cn("absolute left-[5px] top-4 w-[1px] h-full", isActive ? "bg-blue-100" : "bg-slate-50")} />}
            <div className={cn(
                "relative z-10 size-[10px] rounded-full border-2 mt-1 flex items-center justify-center transition-all",
                isCurrent ? "bg-amber-500 border-white ring-2 ring-amber-50 shadow-xs" :
                isActive ? "bg-blue-600 border-white ring-2 ring-blue-50 shadow-xs" : "bg-white border-slate-200"
            )} />
            <div className="pb-3 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                    <span className={cn("text-[9px] font-bold uppercase tracking-tight", 
                        isCurrent ? "text-amber-600" :
                        isActive ? "text-slate-900" : "text-slate-400 opacity-60"
                    )}>{label}</span>
                    {(isActive || isCurrent) && (
                        <span className={cn("text-[7px] px-1.5 py-0.5 rounded-full font-medium border",
                            isCurrent ? "bg-amber-50 text-amber-600 border-amber-100" :
                            "bg-blue-50 text-blue-600 border-blue-100"
                        )}>
                            {formattedDateTime}
                        </span>
                    )}
                    {isCurrent && dept && (
                        <span className="text-[7px] px-1.5 py-0.5 rounded-full font-black uppercase bg-red-50 text-red-600 border border-red-100">
                            {dept} • BALL
                        </span>
                    )}
                </div>
                <p className={cn("text-[8px] font-medium leading-none mt-0.5",
                    isCurrent ? "text-amber-600" : "text-slate-500"
                )}>{desc}</p>
            </div>
        </div>
    )
}

function SupportCategoryList({ labels }: { labels: string[] }) {
    return (
        <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5">
                <div className="p-1 bg-blue-50 rounded text-blue-600 border border-blue-100">
                    <Wrench size={10} />
                </div>
                <span className="text-[8px] font-bold text-slate-400 uppercase tracking-widest">Support Category</span>
            </div>
            <div className="pl-3 border-l border-slate-100 flex flex-wrap gap-1">
                {labels.length > 0 ? labels.map((label, index) => (
                    <span
                        key={`${label}-${index}`}
                        className="inline-flex rounded-full border border-blue-100 bg-blue-50 px-2 py-0.5 text-[8px] font-black uppercase text-blue-700"
                    >
                        {label}
                    </span>
                )) : <span className="text-[12px] font-semibold text-slate-700">NOT_DEFINED</span>}
            </div>
        </div>
    )
}

function ManifestItem({ label, value, icon: Icon, isLongText = false, isHighlight = false, canCopy = false }: { label: string, value: string, icon: any, isLongText?: boolean, isHighlight?: boolean, canCopy?: boolean }) {
    const copyToClipboard = () => {
        if (!value) return
        navigator.clipboard.writeText(value)
        toast.success(`${label} copied`)
    }

    return (
        <div className="flex flex-col gap-1.5 group">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                    <div className="p-1 bg-slate-50 rounded text-slate-400 group-hover:bg-blue-50 group-hover:text-blue-500 transition-all">
                        <Icon size={10} />
                    </div>
                    <span className="text-[8px] font-bold text-slate-400 uppercase tracking-widest">{label}</span>
                </div>
                {canCopy && value && (
                    <button 
                        onClick={copyToClipboard}
                        className="p-1 hover:bg-slate-100 rounded text-slate-300 hover:text-blue-500 transition-all opacity-0 group-hover:opacity-100"
                    >
                        <Copy size={8} />
                    </button>
                )}
            </div>
            <div className={cn(
                "pl-3 border-l border-slate-100 group-hover:border-blue-100 transition-all",
                isLongText ? "min-h-[30px]" : ""
            )}>
                <span className={cn(
                    "block leading-tight font-semibold",
                    isHighlight ? "text-[12px] text-slate-900 font-normal" : "text-[12px] text-slate-700"
                )}>
                    {value || "N/A"}
                </span>
            </div>
        </div>
    )
}

function StatBlock({ label, value, icon: Icon, color = "" }: any) {
    return (
        <div className="bg-white p-5 border border-slate-200/60 shadow-sm rounded-2xl flex flex-col justify-between min-h-[110px] group hover:shadow-md transition-all">
            <div className="flex items-center gap-2.5 text-slate-400 mb-3">
                <div className="p-2 bg-slate-50 rounded-xl group-hover:bg-blue-50 group-hover:text-blue-500 transition-all">
                    <Icon size={14} />
                </div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">{label}</span>
            </div>
            <div className="flex flex-col gap-1.5">
                <span className={cn("text-sm md:text-base font-bold tracking-tight truncate", color || "text-slate-900")}>
                    {value || "NOT_SET"}
                </span>
                <div className="h-[3px] w-8 bg-slate-100 rounded-full group-hover:w-full group-hover:bg-blue-500/20 transition-all duration-500" />
            </div>
        </div>
    )
}

function LoadingScreen() {
    return (
        <div className="h-screen flex flex-col items-center justify-center gap-6 bg-slate-50">
            <div className="relative flex items-center justify-center">
                <div className="absolute size-20 border-2 border-t-blue-600 rounded-full animate-spin border-slate-200" />
                <div className="size-12 bg-white rounded-2xl shadow-lg flex items-center justify-center">
                    <Activity className="text-blue-600 size-6 animate-pulse" />
                </div>
            </div>
            <div className="flex flex-col items-center gap-1">
                <span className="text-[11px] font-black uppercase tracking-[0.4em] text-slate-900 ml-1">Loading Appointment</span>
                <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Synchronizing Record...</span>
            </div>
        </div>
    )
}