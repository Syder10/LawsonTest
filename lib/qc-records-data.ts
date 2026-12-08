import type { SupabaseClient } from "@supabase/supabase-js"
import type { QcRecordRow, QcStatus } from "@/lib/db/types"

// ============================================================================
// The QC record list (QC history, QC dashboard) and its status counts.
//
// The counts are counted by the DATABASE over every record matching the filters,
// not tallied from the rows returned. The list is capped (50 by default, 10 on the
// QC dashboard); tallying the returned rows made "In range" and "Flagged" count only
// the newest 50 while "Inspections" (an exact count) covered the whole period, so
// the tiles did not add up over any busy period (found 2026-12-07).
//
// Each status is one count-only request (head: no rows come back) with the same
// filters as the list, run in parallel.
// ============================================================================

export interface QcRecordFilters {
  from?: string | null
  to?: string | null
  category?: string | null
  recordType?: string | null
  status?: string | null
  search?: string | null
}

export const COUNTED_STATUSES = [
  "in_range",
  "below_range",
  "above_range",
  "out_of_range",
  "standard_not_configured",
  "incomplete",
] as const satisfies readonly QcStatus[]

export type QcStatusCounts = { total: number } & Record<(typeof COUNTED_STATUSES)[number], number>

/**
 * The few filter methods both queries share — the list and each count — so one
 * function applies the same filters to both and they cannot drift apart.
 */
interface FilterChain {
  gte(column: string, value: string): FilterChain
  lte(column: string, value: string): FilterChain
  eq(column: string, value: string): FilterChain
  or(filters: string): FilterChain
}

function applyFilters(q: FilterChain, f: QcRecordFilters): FilterChain {
  let out = q
  if (f.from) out = out.gte("test_date", f.from)
  if (f.to) out = out.lte("test_date", f.to)
  if (f.category) out = out.eq("category", f.category)
  if (f.recordType) out = out.eq("record_type", f.recordType)
  if (f.status) out = out.eq("record_status", f.status)
  if (f.search) {
    out = out.or(
      `record_reference.ilike.%${f.search}%,batch_no.ilike.%${f.search}%,product_name.ilike.%${f.search}%,supplier.ilike.%${f.search}%`,
    )
  }
  return out
}

export async function loadQcRecordList(
  supabase: SupabaseClient,
  filters: QcRecordFilters,
  limit: number,
): Promise<{ records: QcRecordRow[]; statusCounts: QcStatusCounts } | { error: string }> {
  const list = applyFilters(
    supabase
      .from("qc_records")
      .select("*", { count: "exact" })
      .order("test_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(limit) as unknown as FilterChain,
    filters,
  ) as unknown as PromiseLike<{ data: QcRecordRow[] | null; count: number | null; error: { message: string } | null }>

  const countOne = (status: string) =>
    applyFilters(
      supabase.from("qc_records").select("id", { count: "exact", head: true }).eq("record_status", status) as unknown as FilterChain,
      filters,
    ) as unknown as PromiseLike<{ count: number | null; error: { message: string } | null }>

  const [listRes, ...countRes] = await Promise.all([list, ...COUNTED_STATUSES.map(countOne)])
  if (listRes.error) return { error: listRes.error.message }
  const failed = countRes.find((r) => r.error)
  if (failed?.error) return { error: failed.error.message }

  const statusCounts = { total: listRes.count ?? 0 } as QcStatusCounts
  COUNTED_STATUSES.forEach((s, i) => {
    statusCounts[s] = Number(countRes[i].count ?? 0)
  })

  return { records: listRes.data ?? [], statusCounts }
}
