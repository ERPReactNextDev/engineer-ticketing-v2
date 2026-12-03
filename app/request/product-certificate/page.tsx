"use client"

import * as React from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { AlertCircle, ChevronLeft, ChevronRight, Eye, Loader2, RotateCcw } from "lucide-react"
import { AppSidebar } from "@/components/app-sidebar"
import ProtectedPageWrapper from "@/components/protected-page-wrapper"
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { supabase } from "@/utils/supabase"
import { PageHeader } from "@/components/page-header"

type ProductCertificateRequestRow = Record<string, unknown> & {
    id: string | number
    referenceid: string | null
    referenceName: string | null
    client_name: string | null
    product_certificate_request_number: string | null
    status: string | null
}

const PAGE_SIZE = 10

function ProductCertificateRequestContent() {
    const router = useRouter()
    const searchParams = useSearchParams()
    const userId = searchParams?.get("userId")
    const [requests, setRequests] = React.useState<ProductCertificateRequestRow[]>([])
    const [page, setPage] = React.useState(1)
    const [totalCount, setTotalCount] = React.useState(0)
    const [loading, setLoading] = React.useState(true)
    const [error, setError] = React.useState<string | null>(null)
    const [retryKey, setRetryKey] = React.useState(0)

    React.useEffect(() => {
        let active = true
        const fetchRequests = async () => {
            setLoading(true)
            setError(null)
            const from = (page - 1) * PAGE_SIZE
            const to = from + PAGE_SIZE - 1
            const { data, count, error: fetchError } = await supabase
                .from("product_certificate_request")
                .select("id, referenceid, client_name, product_certificate_request_number, status", { count: "exact" })
                .order("created_at", { ascending: false })
                .order("id", { ascending: false })
                .range(from, to)

            if (!active) return

            if (fetchError) {
                console.error("Failed to fetch Product Certificate Requests:", fetchError)
                setError(fetchError.message || "Could not load Product Certificate Requests.")
                setRequests([])
                setTotalCount(0)
            } else {
                const rows = data ?? []
                const referenceIds = Array.from(new Set(
                    rows.map((request) => request.referenceid?.trim()).filter((value): value is string => Boolean(value))
                ))
                let namesByReferenceId = new Map<string, string>()
                if (referenceIds.length > 0) {
                    const { data: users, error: usersError } = await supabase
                        .from("users")
                        .select("ReferenceID, Firstname, Lastname")
                        .in("ReferenceID", referenceIds)

                    if (!active) return
                    if (usersError) {
                        console.error("Could not resolve Product Certificate Request sales associate names:", usersError)
                    } else {
                        namesByReferenceId = new Map((users ?? []).map((user) => [
                            String(user.ReferenceID).trim().toUpperCase(),
                            `${String(user.Firstname ?? "").trim()} ${String(user.Lastname ?? "").trim()}`.trim(),
                        ]))
                    }
                }

                setRequests(rows.map((request) => ({
                    ...request,
                    referenceName: namesByReferenceId.get(request.referenceid?.trim().toUpperCase() ?? "") || null,
                })) as ProductCertificateRequestRow[])
                setTotalCount(count ?? 0)
            }
            setLoading(false)
        }

        void fetchRequests()
        return () => {
            active = false
        }
    }, [page, retryKey])

    const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))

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
                        actions={
                            <Button
                                type="button"
                                onClick={() => setRetryKey((current) => current + 1)}
                                disabled={loading}
                                className="h-8 rounded-lg bg-zinc-900 px-4 text-[10px] font-black uppercase tracking-wider text-white shadow-sm hover:bg-zinc-800"
                            >
                                <RotateCcw className="mr-2 size-3.5" />
                                Refresh
                            </Button>
                        }
                    />
                    <main className="mx-auto w-full max-w-7xl space-y-4 p-4 md:p-6">
                        <section className="overflow-hidden rounded-[20px] border border-zinc-200/60 bg-white shadow-sm">
                            <header className="flex items-center justify-between border-b border-zinc-100 bg-zinc-50/50 px-4 py-3 md:px-6">
                                <div>
                                    <h1 className="text-[11px] font-black uppercase tracking-widest text-zinc-900">Request Records</h1>
                                    <p className="mt-1 text-[9px] font-bold uppercase tracking-wider text-zinc-400">{totalCount} total records</p>
                                </div>
                            </header>

                            {error ? (
                                <div role="alert" className="p-16 text-center">
                                    <div className="mx-auto mb-5 flex size-16 items-center justify-center rounded-[22px] bg-rose-50">
                                        <AlertCircle className="size-8 text-rose-500" />
                                    </div>
                                    <h2 className="text-[13px] font-black uppercase tracking-tight text-zinc-900">Unable to Load Product Certificate Requests</h2>
                                    <p className="mx-auto mt-2 max-w-lg text-[11px] font-bold leading-relaxed text-rose-600">{error}</p>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="mt-5 h-9 rounded-xl border-zinc-200 px-5 text-[10px] font-bold uppercase tracking-wider text-zinc-600"
                                        onClick={() => setRetryKey((current) => current + 1)}
                                    >
                                        Try again
                                    </Button>
                                </div>
                            ) : loading ? (
                                <div className="flex items-center justify-center gap-3 p-16 text-[10px] font-black uppercase tracking-widest text-zinc-400">
                                    <Loader2 className="size-4 animate-spin text-blue-500" />
                                    Loading requests...
                                </div>
                            ) : (
                                <>
                                    <div className="max-w-full overflow-auto">
                                        <Table className="min-w-max">
                                            <TableHeader className="sticky top-0 z-10 bg-zinc-50/80">
                                                <TableRow className="border-zinc-100">
                                                    <TableHead className="h-11 whitespace-nowrap px-4 text-[9px] font-black uppercase tracking-widest text-zinc-400">Request Number</TableHead>
                                                    <TableHead className="h-11 whitespace-nowrap px-4 text-[9px] font-black uppercase tracking-widest text-zinc-400">Client Name</TableHead>
                                                    <TableHead className="h-11 whitespace-nowrap px-4 text-[9px] font-black uppercase tracking-widest text-zinc-400">Sales Associate</TableHead>
                                                    <TableHead className="h-11 whitespace-nowrap px-4 text-[9px] font-black uppercase tracking-widest text-zinc-400">Status</TableHead>
                                                    <TableHead className="h-11 whitespace-nowrap px-4 text-right text-[9px] font-black uppercase tracking-widest text-zinc-400">Action</TableHead>
                                                </TableRow>
                                            </TableHeader>
                                            <TableBody>
                                                {requests.length ? requests.map((request) => (
                                                    <TableRow key={String(request.id)} className="border-zinc-100 hover:bg-zinc-50/60">
                                                        <TableCell className="whitespace-nowrap px-4 py-4 text-[10px] font-black uppercase tracking-wide text-blue-600">
                                                            {request.product_certificate_request_number || "—"}
                                                        </TableCell>
                                                        <TableCell className="px-4 py-4 text-[11px] font-black uppercase tracking-tight text-zinc-900">
                                                            {request.client_name || "—"}
                                                        </TableCell>
                                                        <TableCell className="px-4 py-4 text-[10px] font-bold text-zinc-600">
                                                            {request.referenceName || request.referenceid || "—"}
                                                        </TableCell>
                                                        <TableCell className="px-4 py-4 text-[9px] font-black uppercase tracking-wider text-teal-700">
                                                            {request.status || "—"}
                                                        </TableCell>
                                                        <TableCell className="px-4 py-4 text-right">
                                                            <Button
                                                                type="button"
                                                                variant="outline"
                                                                className="h-8 rounded-lg border-zinc-200 px-3 text-[9px] font-black uppercase tracking-wider"
                                                                onClick={() => {
                                                                    const query = userId ? `?userId=${encodeURIComponent(userId)}` : ""
                                                                    router.push(`/request/product-certificate/${encodeURIComponent(String(request.id))}${query}`)
                                                                }}
                                                            >
                                                                <Eye className="mr-1.5 size-3.5" />
                                                                View
                                                            </Button>
                                                        </TableCell>
                                                    </TableRow>
                                                )) : (
                                                    <TableRow>
                                                        <TableCell colSpan={5} className="h-32 text-center text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                                                            No product certificate requests found
                                                        </TableCell>
                                                    </TableRow>
                                                )}
                                            </TableBody>
                                        </Table>
                                    </div>
                                    <footer className="flex items-center justify-between border-t border-zinc-100 bg-zinc-50/50 p-4">
                                        <p className="text-[9px] font-black uppercase tracking-widest text-zinc-400">
                                            {totalCount === 0
                                                ? "No records"
                                                : `Showing ${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, totalCount)} of ${totalCount}`}
                                        </p>
                                        <div className="flex items-center gap-1">
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="icon"
                                                aria-label="Previous page"
                                                disabled={page <= 1 || loading}
                                                onClick={() => setPage((current) => Math.max(1, current - 1))}
                                                className="size-9 rounded-xl border-zinc-200 bg-white shadow-sm disabled:opacity-50"
                                            >
                                                <ChevronLeft className="size-4" />
                                            </Button>
                                            <span className="flex h-9 items-center rounded-xl border border-zinc-200 bg-white px-4 text-[10px] font-black uppercase tracking-wider text-zinc-800 shadow-sm">
                                                Page {page}<span className="mx-2 text-zinc-300">/</span>{totalPages}
                                            </span>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="icon"
                                                aria-label="Next page"
                                                disabled={page >= totalPages || loading}
                                                onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                                                className="size-9 rounded-xl border-zinc-200 bg-white shadow-sm disabled:opacity-50"
                                            >
                                                <ChevronRight className="size-4" />
                                            </Button>
                                        </div>
                                    </footer>
                                </>
                            )}
                        </section>
                    </main>
                </SidebarInset>
            </SidebarProvider>
        </ProtectedPageWrapper>
    )
}

export default function ProductCertificateRequestPage() {
    return (
        <React.Suspense
            fallback={
                <div className="flex min-h-screen items-center justify-center gap-2 text-sm text-zinc-500">
                    <Loader2 className="size-4 animate-spin" />
                    Loading product certificate requests...
                </div>
            }
        >
            <ProductCertificateRequestContent />
        </React.Suspense>
    )
}
