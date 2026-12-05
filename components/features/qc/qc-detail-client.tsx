"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Clock,
  Edit3,
  FileCheck2,
  FlaskConical,
  History,
  Loader2,
  Printer,
  ShieldAlert,
  ShieldCheck,
  User,
} from "lucide-react"
import {
  getQcRecordType,
  QC_STATUS_CONFIG,
  type QcRecordTypeDef,
  type QcStatus,
} from "@/lib/domain/qc"
import type { QcRecordAmendmentRow, QcRecordResultRow, QcRecordRow } from "@/lib/db/types"
import { Card, Chip, DataTable, EmptyState, Field, PageHeader, Select, TextArea, TextInput, type Column } from "@/components/primitives"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"

export function QcDetailClient({ recordId }: { recordId: string }) {
  const router = useRouter()
  const [record, setRecord] = useState<QcRecordRow | null>(null)
  const [results, setResults] = useState<QcRecordResultRow[]>([])
  const [amendments, setAmendments] = useState<QcRecordAmendmentRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  // Amendment modal state
  const [isAmending, setIsAmending] = useState(false)
  const [amendField, setAmendField] = useState("")
  const [amendOldVal, setAmendOldVal] = useState("")
  const [amendNewVal, setAmendNewVal] = useState("")
  const [amendReason, setAmendReason] = useState("")
  const [savingAmend, setSavingAmend] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const res = await fetch(`/api/qc/records/${recordId}`)
      if (!res.ok) throw new Error("Record not found")
      const json = await res.json()
      setRecord(json.record)
      setResults(json.results || [])
      setAmendments(json.amendments || [])
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [recordId])

  useEffect(() => {
    load()
  }, [load])

  const submitAmendment = async () => {
    if (!amendField || !amendNewVal.trim() || !amendReason.trim()) {
      toast.error("Enter the corrected value and a reason.")
      return
    }

    setSavingAmend(true)
    try {
      const res = await fetch(`/api/qc/records/${recordId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fieldName: amendField,
          oldValue: amendOldVal || undefined,
          newValue: amendNewVal.trim(),
          reason: amendReason.trim(),
        }),
      })

      if (!res.ok) throw new Error("The correction didn’t save")
      toast.success("Correction saved")
      setIsAmending(false)
      setAmendNewVal("")
      setAmendReason("")
      load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "The correction didn’t save")
    } finally {
      setSavingAmend(false)
    }
  }

  if (loading) {
    return (
      <Card padded className="py-20 flex flex-col items-center justify-center space-y-3">
        <Loader2 className="w-8 h-8 animate-spin text-brand-solid" />
        <p className="text-sm font-semibold text-ink-secondary">Loading inspection record details…</p>
      </Card>
    )
  }

  if (error || !record) {
    return (
      <Card padded>
        <EmptyState
          icon={<AlertCircle className="w-6 h-6 text-critical" />}
          title="Inspection not found"
          description="The requested QC record could not be loaded or you do not have permission to view it."
          action={
            <Link
              href="/dashboard/qc/history"
              className="h-10 px-4 rounded-xl bg-brand-solid text-brand-ink text-sm font-bold inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-4 h-4" /> Return to QC History
            </Link>
          }
        />
      </Card>
    )
  }

  const typeDef: QcRecordTypeDef | undefined = getQcRecordType(record.record_type)
  const statusCfg = QC_STATUS_CONFIG[record.record_status as QcStatus]

  const resultColumns: Column<QcRecordResultRow>[] = [
    {
      key: "parameter",
      header: "Test Parameter",
      primary: true,
      cell: (r) => <span className="font-bold text-ink-primary">{r.parameter_label}</span>,
    },
    {
      key: "value",
      header: "Recorded Value",
      cell: (r) => (
        <span className="font-black text-ink-primary tnum text-sm">
          {r.numeric_value !== null ? `${r.numeric_value} ${r.unit || ""}` : r.text_value || "—"}
        </span>
      ),
    },
    {
      key: "standard",
      header: "Approved Standard",
      cell: (r) => (
        <span className="text-xs font-semibold text-ink-secondary">
          {r.evaluation_note || "Standard not configured"}
        </span>
      ),
    },
    {
      key: "status",
      header: "Evaluation",
      cell: (r) => {
        const cfg = QC_STATUS_CONFIG[r.evaluated_status as QcStatus]
        return (
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border ${
              cfg?.badgeClass || "bg-surface-sunken"
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${cfg?.dotClass || "bg-ink-muted"}`} />
            {cfg?.label || r.evaluated_status}
          </span>
        )
      },
    },
  ]

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-16">
      <PageHeader
        title={record.record_reference}
        description={`${typeDef?.label || record.record_type} · ${record.category.toUpperCase()}`}
        backHref="/dashboard/qc/history"
        backLabel="Back to QC History"
        actions={
          <div className="flex items-center gap-2">
            <button
              onClick={() => window.print()}
              className="min-h-11 sm:min-h-9 px-3 flex items-center gap-1.5 rounded-xl border border-hairline bg-surface-card text-sm font-semibold text-ink-secondary hover:border-brand transition-[border-color,transform] duration-[var(--dur-press)] active:scale-[0.97]"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" /> Print
            </button>
            <button
              onClick={() => {
                setAmendField(results[0]?.parameter_label || "Result")
                setAmendOldVal(String(results[0]?.numeric_value ?? results[0]?.text_value ?? ""))
                setIsAmending(true)
              }}
              className="min-h-11 sm:min-h-9 px-3 flex items-center gap-1.5 rounded-xl border border-hairline bg-surface-card text-sm font-semibold text-ink-secondary hover:border-brand transition-[border-color,transform] duration-[var(--dur-press)] active:scale-[0.97]"
            >
              <Edit3 className="w-3.5 h-3.5" aria-hidden="true" /> Correct record
            </button>
          </div>
        }
      />

      {/* Primary Status Banner */}
      <div
        className={`rounded-2xl border p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 ${
          statusCfg?.badgeClass || "bg-surface-card"
        }`}
      >
        <div className="flex items-center gap-3">
          {record.record_status === "in_range" ? (
            <ShieldCheck className="w-8 h-8 text-good shrink-0" />
          ) : (
            <ShieldAlert className="w-8 h-8 text-warning shrink-0" />
          )}
          <div>
            <h2 className="text-base font-bold">
              {statusCfg?.label || record.record_status}
            </h2>
            <p className="text-xs opacity-90 mt-0.5">
              {record.record_status === "in_range"
                ? "Every reading is within its QC standard."
                : "At least one reading is outside its QC standard."}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs font-semibold">
          <Calendar className="w-4 h-4" /> {record.test_date}
          <Clock className="w-4 h-4 ml-2" /> {record.test_time}
        </div>
      </div>

      {/* Metadata Card */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-surface-card p-4 rounded-xl border border-hairline">
          <span className="text-xs font-bold text-ink-secondary">Inspected by</span>
          <p className="text-sm font-bold text-ink-primary mt-1">{record.submitted_by}</p>
        </div>
        <div className="bg-surface-card p-4 rounded-xl border border-hairline">
          <span className="text-xs font-bold text-ink-secondary">Day</span>
          <p className="text-sm font-bold text-ink-primary mt-1">{record.day_name || "—"}</p>
        </div>
        <div className="bg-surface-card p-4 rounded-xl border border-hairline">
          <span className="text-xs font-bold text-ink-secondary">Batch</span>
          <p className="text-sm font-bold text-ink-primary mt-1">{record.batch_no || "—"}</p>
        </div>
        <div className="bg-surface-card p-4 rounded-xl border border-hairline">
          <span className="text-xs font-bold text-ink-secondary">Origin or supplier</span>
          <p className="text-sm font-bold text-ink-primary mt-1">
            {record.origin || record.supplier || "Lawson Internal"}
          </p>
        </div>
      </div>

      {/* Evaluated Results Table */}
      <Card padded className="space-y-4">
        <div className="flex items-center justify-between pb-2 border-b border-hairline">
          <div>
            <h3 className="text-sm font-bold text-ink-primary">Readings</h3>
            <p className="text-xs text-ink-secondary">
              Each reading against the limit the QC manager has set for it.
            </p>
          </div>
          <Chip tone="neutral">{results.length} readings</Chip>
        </div>

        <DataTable
          columns={resultColumns}
          rows={results}
          rowKey={(r) => r.id}
          empty={
            <EmptyState
              compact
              title="No parameters evaluated"
              description="This record holds no evaluated parameter rows."
            />
          }
        />
      </Card>

      {/* Amendment Audit Trail (§9 of spec) */}
      {amendments.length > 0 && (
        <Card padded className="space-y-3">
          <div className="flex items-center gap-2 text-ink-secondary">
            <History className="w-4 h-4 text-brand-solid" />
            <h3 className="text-sm font-bold text-ink-primary">Corrections</h3>
          </div>
          <div className="space-y-2">
            {amendments.map((a) => (
              <div
                key={a.id}
                className="p-3 rounded-xl border border-hairline bg-surface-sunken text-xs space-y-1"
              >
                <div className="flex items-center justify-between font-bold text-ink-primary">
                  <span>Field: {a.field_name}</span>
                  <span className="text-ink-muted font-normal">{new Date(a.amended_at).toLocaleString()}</span>
                </div>
                <p className="text-ink-secondary">
                  Value changed from <code className="font-bold">{a.old_value || "empty"}</code> to{" "}
                  <code className="font-bold text-brand-solid">{a.new_value}</code>
                </p>
                <p className="text-ink-muted">Reason: {a.reason}</p>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* On the Dialog primitive. The hand-rolled overlay this replaced had no focus
          trap, no Escape, no scroll lock, labels not tied to their inputs, and 12px
          inputs — which make iOS zoom the page on every focus. */}
      <Dialog open={isAmending} onOpenChange={(open) => !savingAmend && setIsAmending(open)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Correct this inspection</DialogTitle>
            <DialogDescription>Every correction is kept in the audit history with your name and the time.</DialogDescription>
          </DialogHeader>

          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault()
              void submitAmendment()
            }}
          >
            <Field label="Field" required>
              {(p) => (
                <Select
                  {...p}
                  value={amendField}
                  onChange={(e) => {
                    const f = e.target.value
                    setAmendField(f)
                    const found = results.find((r) => r.parameter_label === f)
                    setAmendOldVal(String(found?.numeric_value ?? found?.text_value ?? ""))
                  }}
                >
                  {results.map((r) => (
                    <option key={r.id} value={r.parameter_label}>
                      {r.parameter_label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>

            <Field label="Corrected value" required hint={amendOldVal ? `Currently ${amendOldVal}` : undefined}>
              {(p) => <TextInput {...p} value={amendNewVal} onChange={(e) => setAmendNewVal(e.target.value)} required />}
            </Field>

            <Field label="Reason" required hint="For example: typing error, or the sample was re-tested.">
              {(p) => <TextArea {...p} rows={2} value={amendReason} onChange={(e) => setAmendReason(e.target.value)} required />}
            </Field>

            <DialogFooter className="border-t border-hairline pt-4">
              <Button type="button" variant="outline" onClick={() => setIsAmending(false)} disabled={savingAmend}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingAmend}>
                {savingAmend ? "Saving…" : "Save correction"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
