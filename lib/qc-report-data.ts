import type { SupabaseClient } from "@supabase/supabase-js"
import { fetchAllPages } from "@/lib/db/paginate"
import {
  buildQcReport,
  type QcReport,
  type QcReportRecord,
  type QcReportResult,
  type QcReportStandardChange,
} from "@/lib/domain/qc-report"
import type { QcCategory, QcStatus } from "@/lib/db/types"

// ============================================================================
// Loads one QC report period and hands it to buildQcReport. Shared by the report
// endpoint and its Excel export, so the download is exactly what the page shows.
//
// Runs on the caller's RLS-bound client: qc_records, qc_record_results and
// qc_standard_changes are readable only by can_access_qc() (migration 0013), so a
// non-QC session gets nothing even if a guard were missed.
//
// Every list is read with fetchAllPages, ordered by id — PostgREST truncates at its
// row cap without an error, and a quarter of results (~6 readings an inspection)
// passes it easily.
//
// Results are matched to the period through an INNER embed on their record's
// date, not `.in("qc_record_id", ids)`: a month of ids in a query string runs past
// URL length limits.
// ============================================================================

type Row = Record<string, unknown>

const str = (v: unknown): string => (v == null ? "" : String(v))
const strOrNull = (v: unknown): string | null => (v == null || v === "" ? null : String(v))

export async function loadQcReport(
  supabase: SupabaseClient,
  { from, to, includeManagerSections }: { from: string; to: string; includeManagerSections: boolean },
): Promise<{ report: QcReport } | { error: string }> {
  const [recordsRes, resultsRes] = await Promise.all([
    fetchAllPages<Row>((a, b) =>
      supabase
        .from("qc_records")
        .select("id, record_reference, category, record_type, test_date, test_time, batch_no, record_status, submitted_by, user_id")
        .gte("test_date", from)
        .lte("test_date", to)
        .order("id")
        .range(a, b),
    ),
    fetchAllPages<Row>((a, b) =>
      supabase
        .from("qc_record_results")
        .select("id, qc_record_id, parameter_key, parameter_label, unit, evaluated_status, qc_records!inner(test_date)")
        .gte("qc_records.test_date", from)
        .lte("qc_records.test_date", to)
        .order("id")
        .range(a, b),
    ),
  ])
  if (recordsRes.error) return { error: recordsRes.error.message }
  if (resultsRes.error) return { error: resultsRes.error.message }

  const records: QcReportRecord[] = recordsRes.data.map((r) => ({
    id: str(r.id),
    record_reference: str(r.record_reference),
    category: str(r.category) as QcCategory,
    record_type: str(r.record_type),
    test_date: str(r.test_date).slice(0, 10),
    test_time: strOrNull(r.test_time),
    batch_no: strOrNull(r.batch_no),
    record_status: str(r.record_status) as QcStatus,
    submitted_by: str(r.submitted_by),
    user_id: strOrNull(r.user_id),
  }))

  const results: QcReportResult[] = resultsRes.data.map((r) => ({
    qc_record_id: str(r.qc_record_id),
    parameter_key: str(r.parameter_key),
    parameter_label: str(r.parameter_label),
    unit: strOrNull(r.unit),
    evaluated_status: str(r.evaluated_status) as QcStatus,
  }))

  let standardChanges: QcReportStandardChange[] = []
  if (includeManagerSections) {
    // Changes made during the period, on the same calendar dates as the records.
    const changesRes = await fetchAllPages<Row>((a, b) =>
      supabase
        .from("qc_standard_changes")
        .select("id, standard_id, previous_values, new_values, reason, created_at, qc_standards(record_type, parameter_label), profiles(full_name)")
        .gte("created_at", `${from}T00:00:00Z`)
        .lte("created_at", `${to}T23:59:59.999Z`)
        .order("id")
        .range(a, b),
    )
    if (changesRes.error) return { error: changesRes.error.message }
    standardChanges = changesRes.data.map((c) => {
      const std = (Array.isArray(c.qc_standards) ? c.qc_standards[0] : c.qc_standards) as Row | null
      const who = (Array.isArray(c.profiles) ? c.profiles[0] : c.profiles) as Row | null
      return {
        standard_id: str(c.standard_id),
        record_type: strOrNull(std?.record_type),
        parameter_label: strOrNull(std?.parameter_label),
        previous_values: (c.previous_values as Record<string, unknown> | null) ?? null,
        new_values: (c.new_values as Record<string, unknown>) ?? {},
        reason: str(c.reason),
        // Null when the profile is not readable to this session — shown as "—".
        changed_by_name: strOrNull(who?.full_name),
        created_at: str(c.created_at),
      }
    })
  }

  return {
    report: buildQcReport({ from, to, records, results, includeManagerSections, standardChanges }),
  }
}
