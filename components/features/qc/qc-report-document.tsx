"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { formatReportDate, fmtInt, fmtOneDecimal, isIsoDate, todayISO } from "@/lib/domain/report-document"
import { QC_STATUS_LABEL, validateQcPeriod, type QcReport } from "@/lib/domain/qc-report"
import { getQcRecordType } from "@/lib/domain/qc"
import {
  ReportDesk,
  ReportPaper,
  ReportPrintStyles,
  ReportSignOff,
  ReportSkeleton,
  ReportTable,
  ReportToolbar,
  ToolbarField,
  printDocument,
  toolbarInputClass,
} from "@/components/features/reports/report-document"

// ============================================================================
// Quality Control Report — the official A4 document.
//
// The plant's house document format (business decision, 2026-12-07: the official
// QC format does not wait on a separate sign-off of the layout): the same paper,
// repeating "LAWSON LLC – QUALITY CONTROL DEPARTMENT" header, grid tables and
// Prepared by / Checked by sign-off as the Monthly Stock Report and the Procurement
// Stock Analysis Report, so a QC report files alongside them.
//
// Every figure comes from /api/qc/report — the same response the QC reports page
// renders, computed in lib/domain/qc-report — so the paper and the screen agree.
// The QC Manager's sections (officer activity, standard changes) print only when
// the API sent them, i.e. when the QC Manager prints.
//
// No polling: a document should not change under the person preparing it.
// Refresh data is explicit, as on the other reports.
// ============================================================================

const DEPARTMENT = "Quality Control Department"
type Phase = "loading" | "error" | "ready"

const pct = (v: number | null) => (v == null ? "—" : `${fmtOneDecimal(v)}%`)
const typeLabel = (key: string | null) => (key ? (getQcRecordType(key)?.label ?? key) : "—")
const limits = (v: Record<string, unknown> | null) => {
  if (!v) return "—"
  const lo = v.lower_limit
  const hi = v.upper_limit
  if (lo == null && hi == null) return "No limits"
  if (lo != null && hi != null) return `${lo} – ${hi}`
  return lo != null ? `≥ ${lo}` : `≤ ${hi}`
}

export function QcReportDocument({
  preparedBy,
  initialFrom,
  initialTo,
}: {
  preparedBy: string | null
  initialFrom: string
  initialTo: string
}) {
  const [today] = useState(todayISO)
  const [from, setFrom] = useState(initialFrom)
  const [to, setTo] = useState(initialTo)
  const [data, setData] = useState<QcReport | null>(null)
  const [phase, setPhase] = useState<Phase>("loading")
  const requestRef = useRef(0)

  const load = useCallback(async (f: string, t: string) => {
    const seq = ++requestRef.current
    setPhase("loading")
    try {
      const res = await fetch(`/api/qc/report?from=${f}&to=${t}`)
      if (!res.ok) throw new Error()
      const json = (await res.json()) as QcReport
      if (seq !== requestRef.current) return // a newer period was asked for
      setData(json)
      setPhase("ready")
    } catch {
      if (seq === requestRef.current) setPhase("error")
    }
  }, [])

  useEffect(() => {
    if (validateQcPeriod(from, to).ok) void load(from, to)
  }, [load, from, to])

  const t = data?.totals
  const isEmpty = phase === "ready" && t?.inspections === 0
  const canPrint = phase === "ready" && !!data
  const fileName = `Quality Control Report ${from} to ${to}`

  return (
    <div className="space-y-4">
      <ReportPrintStyles />

      <ReportToolbar
        onRefresh={() => void load(from, to)}
        refreshing={phase === "loading"}
        onPrint={() => printDocument(fileName)}
        onDownload={() => printDocument(fileName)}
        canPrint={canPrint}
      >
        <ToolbarField label="From">
          <input type="date" className={toolbarInputClass} value={from} max={to} onChange={(e) => isIsoDate(e.target.value) && setFrom(e.target.value)} />
        </ToolbarField>
        <ToolbarField label="To">
          <input type="date" className={toolbarInputClass} value={to} min={from} max={today} onChange={(e) => isIsoDate(e.target.value) && setTo(e.target.value)} />
        </ToolbarField>
      </ReportToolbar>

      <ReportDesk busy={phase === "loading"}>
        <ReportPaper department={DEPARTMENT} label="Quality Control Report">
          <h1 className="rd-title">Quality Control Report</h1>
          <p className="rd-dateline">
            Period: {formatReportDate(from)} – {formatReportDate(to)}
            {data ? ` (${data.period.days} day${data.period.days === 1 ? "" : "s"})` : ""}
          </p>

          {phase === "loading" && !data && (
            <div className="rd-section">
              <span className="sr-only" role="status">
                Loading report
              </span>
              <ReportSkeleton lines={14} />
            </div>
          )}

          {phase === "error" && (
            <div className="rd-section" role="alert">
              <p>The report data could not be loaded. Check your connection and try again.</p>
              <button
                type="button"
                className="no-print mt-3 h-11 px-4 rounded-xl bg-brand-solid text-brand-ink text-sm font-bold"
                onClick={() => void load(from, to)}
              >
                Retry
              </button>
            </div>
          )}

          {isEmpty && (
            <div className="rd-section">
              <p>No QC inspections were recorded in this period.</p>
            </div>
          )}

          {data && t && !isEmpty && phase !== "error" && (
            <div style={{ opacity: phase === "loading" ? 0.6 : 1, transition: "opacity 160ms" }}>
              {/* 1. Summary */}
              <section className="rd-section" aria-labelledby="qcr-summary">
                <h2 id="qcr-summary">Summary of Results</h2>
                <ReportTable
                  compact
                  caption="% in range = in range ÷ inspections that could be judged (in range + out of range). Inspections with no standard set or incomplete readings cannot pass or fail and are reported separately."
                >
                  <tbody>
                    <tr><th scope="row">Inspections recorded</th><td className="rd-num">{fmtInt(t.inspections)}</td></tr>
                    <tr><th scope="row">In range</th><td className="rd-num">{fmtInt(t.inRange)}</td></tr>
                    <tr>
                      <th scope="row">Out of range</th>
                      <td className={`rd-num ${t.outOfRange > 0 ? "rd-red" : ""}`}>{fmtInt(t.outOfRange)}</td>
                    </tr>
                    <tr><th scope="row">No standard set</th><td className="rd-num">{fmtInt(t.notConfigured)}</td></tr>
                    <tr><th scope="row">Incomplete or not evaluated</th><td className="rd-num">{fmtInt(t.incomplete)}</td></tr>
                    <tr><th scope="row">% in range</th><td className="rd-num">{pct(t.inRangePct)}</td></tr>
                  </tbody>
                </ReportTable>
              </section>

              {/* 2. Out-of-range inspections — all of them, not the screen's first 30. */}
              <section className="rd-section" aria-labelledby="qcr-attention">
                <h2 id="qcr-attention" className="rd-h2-green">Out-of-Range Inspections</h2>
                {data.attention.length === 0 ? (
                  <p>Every inspection that could be judged was in range.</p>
                ) : (
                  <ReportTable compact>
                    <thead>
                      <tr>
                        <th scope="col">Reference</th>
                        <th scope="col">Date</th>
                        <th scope="col">Test Type</th>
                        <th scope="col">Batch</th>
                        <th scope="col">Readings Out of Range</th>
                        <th scope="col">Officer</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.attention.map((a) => (
                        <tr key={a.id}>
                          {/* nowrap: a reference split across lines ("QC-20261207-" / "003") reads as two codes. */}
                          <th scope="row" style={{ whiteSpace: "nowrap" }}>{a.reference}</th>
                          <td>
                            {formatReportDate(a.date)}
                            {a.time ? ` ${a.time}` : ""}
                          </td>
                          <td>{a.recordTypeLabel}</td>
                          <td>{a.batchNo ?? "—"}</td>
                          <td className="rd-red">{a.flaggedReadings.length ? a.flaggedReadings.join(", ") : QC_STATUS_LABEL[a.status]}</td>
                          <td>{a.submittedBy}</td>
                        </tr>
                      ))}
                    </tbody>
                  </ReportTable>
                )}
              </section>

              {/* 3. By test type */}
              <section className="rd-section" aria-labelledby="qcr-types">
                <h2 id="qcr-types">Results by Test Type</h2>
                <ReportTable compact>
                  <thead>
                    <tr>
                      <th scope="col">Test Type</th>
                      <th scope="col" className="rd-num">Inspections</th>
                      <th scope="col" className="rd-num">In Range</th>
                      <th scope="col" className="rd-num">Out of Range</th>
                      <th scope="col" className="rd-num">No Standard</th>
                      <th scope="col" className="rd-num">% In Range</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.byType.map((r) => (
                      <tr key={r.recordType}>
                        <th scope="row">{r.label}</th>
                        <td className="rd-num">{fmtInt(r.inspections)}</td>
                        <td className="rd-num">{fmtInt(r.inRange)}</td>
                        <td className={`rd-num ${r.outOfRange > 0 ? "rd-red" : ""}`}>{fmtInt(r.outOfRange)}</td>
                        <td className="rd-num">{fmtInt(r.notConfigured)}</td>
                        <td className="rd-num">{pct(r.inRangePct)}</td>
                      </tr>
                    ))}
                  </tbody>
                </ReportTable>
              </section>

              {/* 4. Readings out of range */}
              <section className="rd-section" aria-labelledby="qcr-params">
                <h2 id="qcr-params">Readings Out of Range</h2>
                {data.parameters.length === 0 ? (
                  <p>No reading was out of range in this period.</p>
                ) : (
                  <ReportTable compact>
                    <thead>
                      <tr>
                        <th scope="col">Reading</th>
                        <th scope="col">Test Type</th>
                        <th scope="col" className="rd-num">Below</th>
                        <th scope="col" className="rd-num">Above</th>
                        <th scope="col" className="rd-num">Out of Range</th>
                        <th scope="col" className="rd-num">% Out</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.parameters.map((p) => (
                        <tr key={`${p.recordType}|${p.parameterKey}`}>
                          <th scope="row">
                            {p.parameterLabel}
                            {p.unit ? ` (${p.unit})` : ""}
                          </th>
                          <td>{p.recordTypeLabel}</td>
                          <td className="rd-num">{fmtInt(p.below)}</td>
                          <td className="rd-num">{fmtInt(p.above)}</td>
                          <td className="rd-num rd-red">
                            {fmtInt(p.outOfRange)} of {fmtInt(p.readings)}
                          </td>
                          <td className="rd-num">{pct(p.outOfRangePct)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </ReportTable>
                )}
              </section>

              {/* 5–6. QC Manager only: present only when the API sent them. */}
              {data.byOfficer && (
                <section className="rd-section" aria-labelledby="qcr-officers">
                  <h2 id="qcr-officers">Inspections by Officer</h2>
                  <ReportTable compact>
                    <thead>
                      <tr>
                        <th scope="col">Officer</th>
                        <th scope="col" className="rd-num">Inspections</th>
                        <th scope="col" className="rd-num">Out of Range Found</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.byOfficer.map((o) => (
                        <tr key={o.officer}>
                          <th scope="row">{o.officer}</th>
                          <td className="rd-num">{fmtInt(o.inspections)}</td>
                          <td className="rd-num">{fmtInt(o.outOfRange)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </ReportTable>
                </section>
              )}

              {data.standardChanges && (
                <section className="rd-section" aria-labelledby="qcr-standards">
                  <h2 id="qcr-standards">Standard Changes in the Period</h2>
                  {data.standardChanges.length === 0 ? (
                    <p>No QC standard was changed in this period.</p>
                  ) : (
                    <ReportTable compact>
                      <thead>
                        <tr>
                          <th scope="col">Date</th>
                          <th scope="col">Reading</th>
                          <th scope="col">Test Type</th>
                          <th scope="col">Before</th>
                          <th scope="col">After</th>
                          <th scope="col">Reason</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.standardChanges.map((c, i) => (
                          <tr key={`${c.standard_id}-${i}`}>
                            <td>{formatReportDate(c.created_at.slice(0, 10))}</td>
                            <th scope="row">{c.parameter_label ?? "—"}</th>
                            <td>{typeLabel(c.record_type)}</td>
                            <td style={{ whiteSpace: "nowrap" }}>{limits(c.previous_values)}</td>
                            <td style={{ whiteSpace: "nowrap" }}>{limits(c.new_values)}</td>
                            <td>{c.reason}</td>
                          </tr>
                        ))}
                      </tbody>
                    </ReportTable>
                  )}
                </section>
              )}

              <ReportSignOff preparedBy={preparedBy} owner="qc" />
            </div>
          )}
        </ReportPaper>
      </ReportDesk>
    </div>
  )
}
