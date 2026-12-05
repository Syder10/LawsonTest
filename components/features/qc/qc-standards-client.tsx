"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { toast } from "sonner"
import {
  ArrowLeft,
  CheckCircle2,
  Filter,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react"
import {
  getQcRecordType,
  QC_RECORD_TYPES,
} from "@/lib/domain/qc"
import type { QcStandardRow } from "@/lib/db/types"
import {
  Card,
  Chip,
  DataTable,
  EmptyState,
  Field,
  NumberInput,
  PageHeader,
  Select,
  StatTile,
  TextArea,
  TextInput,
  type Column,
} from "@/components/primitives"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

const qcTypesList = Object.values(QC_RECORD_TYPES)

export function QcStandardsClient({ isManager }: { isManager: boolean }) {
  const [standards, setStandards] = useState<QcStandardRow[]>([])
  const [filterType, setFilterType] = useState<string>("")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  // New standard modal state
  const [showAddModal, setShowAddModal] = useState(false)
  const [newRecordType, setNewRecordType] = useState(qcTypesList[0]?.key || "treated_water_ro")
  const [newParamKey, setNewParamKey] = useState("")
  const [newParamLabel, setNewParamLabel] = useState("")
  const [newUnit, setNewUnit] = useState("")
  const [newLower, setNewLower] = useState<string>("")
  const [newUpper, setNewUpper] = useState<string>("")
  const [newReason, setNewReason] = useState("")
  const [isSubmitting, setIsSubmitting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const res = await fetch("/api/qc/standards")
      if (!res.ok) throw new Error("Failed to load standards")
      const json = await res.json()
      setStandards(json.standards ?? [])
    } catch {
      setError(true)
      toast.error("Could not load QC standards")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const filtered = standards.filter((s) => {
    if (!filterType) return true
    return s.record_type === filterType
  })

  const handleSubmitNew = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newParamKey || !newParamLabel) {
      toast.error("Enter a parameter and its key.")
      return
    }
    if (!newReason) {
      toast.error("Enter a reason for the audit trail.")
      return
    }

    const lowerNum = newLower.trim() !== "" ? Number(newLower) : null
    const upperNum = newUpper.trim() !== "" ? Number(newUpper) : null
    // The limit inputs are text with a decimal keypad (NumberInput), not
    // type="number", so the browser no longer rejects "abc" — check here.
    if (Number.isNaN(lowerNum) || Number.isNaN(upperNum)) {
      toast.error("Limits must be numbers.")
      return
    }

    setIsSubmitting(true)
    try {
      const res = await fetch("/api/qc/standards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recordType: newRecordType,
          parameterKey: newParamKey.trim().toLowerCase().replace(/\s+/g, "_"),
          parameterLabel: newParamLabel.trim(),
          unit: newUnit.trim() || null,
          lowerLimit: lowerNum,
          upperLimit: upperNum,
          isInclusive: true,
          reason: newReason.trim(),
        }),
      })

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}))
        throw new Error(errJson.error || "Failed to create standard")
      }

      toast.success("Standard saved")
      setShowAddModal(false)
      setNewParamKey("")
      setNewParamLabel("")
      setNewUnit("")
      setNewLower("")
      setNewUpper("")
      setNewReason("")
      load()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error saving standard")
    } finally {
      setIsSubmitting(false)
    }
  }

  const columns: Column<QcStandardRow>[] = [
    {
      key: "record_type",
      header: "Record type",
      cell: (s) => {
        const typeDef = getQcRecordType(s.record_type)
        return (
          <div className="flex flex-col">
            <span className="font-medium text-ink-primary">
              {typeDef?.label ?? s.record_type}
            </span>
            <span className="text-xs text-ink-muted">
              {typeDef?.category ?? "General"}
            </span>
          </div>
        )
      },
    },
    {
      key: "parameter_label",
      header: "Parameter",
      cell: (s) => (
        <div className="flex flex-col">
          <span className="font-semibold text-ink-primary">{s.parameter_label}</span>
          <span className="font-mono text-xs text-ink-muted">{s.parameter_key}</span>
        </div>
      ),
    },
    {
      key: "range",
      header: "Allowed range",
      cell: (s) => {
        const hasRange = s.lower_limit != null || s.upper_limit != null
        if (!hasRange) {
          return <span className="text-xs italic text-ink-muted">Visual check</span>
        }
        return (
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-surface-card px-2.5 py-1 text-sm font-semibold text-ink-primary">
            {s.lower_limit != null && s.upper_limit != null ? (
              <span>
                {s.lower_limit} – {s.upper_limit}
              </span>
            ) : s.lower_limit != null ? (
              <span>≥ {s.lower_limit}</span>
            ) : (
              <span>≤ {s.upper_limit}</span>
            )}
            {s.unit && <span className="font-normal text-ink-muted">{s.unit}</span>}
          </div>
        )
      },
    },
    {
      key: "status",
      header: "Status",
      cell: (s) => (
        <Chip tone={s.is_active ? "good" : "neutral"}>
          {s.is_active ? "Active" : "Inactive"}
        </Chip>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title="QC standards"
        description="The limits each QC reading is checked against."
        actions={
          <>
            {/* asChild: a <button> inside an <a> is invalid HTML and is announced
                twice by screen readers. */}
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard/qc">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                QC home
              </Link>
            </Button>
            <Button variant="outline" size="sm" onClick={load} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
              Refresh
            </Button>
            {isManager && (
              <Button size="sm" onClick={() => setShowAddModal(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add standard
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatTile
          label="Standards"
          value={standards.length}
          icon={<SlidersHorizontal className="h-4 w-4" />}
          accent="brand"
        />
        <StatTile
          label="Active"
          value={standards.filter((s) => s.is_active).length}
          icon={<CheckCircle2 className="h-4 w-4" />}
          accent="good"
        />
        <StatTile
          label="Record types covered"
          value={new Set(standards.map((s) => s.record_type)).size}
          icon={<Layers className="h-4 w-4" />}
          accent="neutral"
        />
      </div>

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-ink-muted" />
            <span className="text-sm font-medium text-ink-primary">Record type</span>
            <div className="w-64">
              <Select
                value={filterType}
                onChange={(e) => setFilterType(e.target.value)}
              >
                <option value="">All record types ({standards.length})</option>
                {qcTypesList.map((rt) => (
                  <option key={rt.key} value={rt.key}>
                    {rt.label}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          {filterType && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setFilterType("")}
              className="text-xs text-ink-muted hover:text-ink-primary"
            >
              Reset filter
            </Button>
          )}
        </div>

        {loading ? (
          <div className="flex h-48 items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-ink-muted" />
          </div>
        ) : error ? (
          <EmptyState
            title="Standards didn’t load"
            description="Check the connection and try again."
            action={
              <Button variant="outline" size="sm" onClick={load}>
                Retry
              </Button>
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No standards for this record type"
            description="Pick another record type, or add a standard."
          />
        ) : (
          <DataTable
            rows={filtered}
            columns={columns}
            rowKey={(s) => s.id}
          />
        )}
      </Card>

      {/* On the Dialog primitive: the hand-rolled overlay this replaced had no focus
          trap, no Escape, no scroll lock, and an unlabelled "✕" close button. */}
      <Dialog open={showAddModal} onOpenChange={(open) => !isSubmitting && setShowAddModal(open)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Add a QC standard</DialogTitle>
            <DialogDescription>New readings of this parameter are checked against these limits.</DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmitNew} className="space-y-4">
            <Field label="Record type" required>
              {(p) => (
                <Select {...p} value={newRecordType} onChange={(e) => setNewRecordType(e.target.value)}>
                  {qcTypesList.map((rt) => (
                    <option key={rt.key} value={rt.key}>
                      {rt.category} · {rt.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Parameter" required hint="As it appears on the QC sheet, e.g. pH at 25°C">
                {(p) => (
                  <TextInput
                    {...p}
                    value={newParamLabel}
                    onChange={(e) => {
                      setNewParamLabel(e.target.value)
                      if (!newParamKey) {
                        setNewParamKey(e.target.value.toLowerCase().replace(/[^a-z0-9]/g, "_"))
                      }
                    }}
                    required
                  />
                )}
              </Field>
              <Field label="Key" required hint="Lowercase, no spaces, e.g. ph">
                {(p) => (
                  <TextInput
                    {...p}
                    value={newParamKey}
                    onChange={(e) => setNewParamKey(e.target.value)}
                    className="font-mono"
                    required
                  />
                )}
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <Field label="Unit" className="col-span-2 sm:col-span-1">
                {(p) => <TextInput {...p} value={newUnit} onChange={(e) => setNewUnit(e.target.value)} placeholder="ppm, %" />}
              </Field>
              <Field label="Lower limit">
                {(p) => <NumberInput {...p} value={newLower} onChange={(e) => setNewLower(e.target.value)} placeholder="None" />}
              </Field>
              <Field label="Upper limit">
                {(p) => <NumberInput {...p} value={newUpper} onChange={(e) => setNewUpper(e.target.value)} placeholder="None" />}
              </Field>
            </div>

            <Field label="Reason" required hint="Kept in the audit trail with this standard.">
              {(p) => <TextArea {...p} value={newReason} onChange={(e) => setNewReason(e.target.value)} required />}
            </Field>

            <DialogFooter className="border-t border-hairline pt-4">
              <Button type="button" variant="outline" onClick={() => setShowAddModal(false)} disabled={isSubmitting}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                {isSubmitting ? "Saving…" : "Save standard"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
