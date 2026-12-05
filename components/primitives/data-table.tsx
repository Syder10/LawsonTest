import type { ReactNode } from "react"
import Link from "next/link"
import { cn } from "@/lib/utils"

// ============================================================================
// DataTable — a wide table that stays usable on a 360px phone.
//
// Replaces 5 hand-rolled table headers (all spelling the same thing differently)
// and, more importantly, fixes the mobile story: the procurement stock page's
// 11-column table only offered horizontal scroll, needing roughly three screens
// of sideways drag with no affordance and no frozen first column.
//
// Below `sm` each row renders as a CARD of label/value pairs instead of a table
// row. Columns marked `primary` become the card's heading; `hideOnMobile` columns
// drop out of the card entirely.
//
// Figures use tabular-nums so digits align down a column — the one place equal
// width digits are correct (a large standalone number should NOT use them).
// ============================================================================

export interface Column<T> {
  key: string
  header: ReactNode
  /** Cell contents. */
  cell: (row: T) => ReactNode
  align?: "left" | "right"
  /** Renders as the card heading in the mobile layout. Exactly one column. */
  primary?: boolean
  /** Omitted from the mobile card — detail that isn't worth the vertical space. */
  hideOnMobile?: boolean
  /** Align digits vertically (numeric columns). */
  numeric?: boolean
  /** Sits above a whole-row link so its own controls (a button) stay clickable
      without triggering the row navigation. Only meaningful with `rowHref`. */
  interactive?: boolean
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  empty,
  className,
  rowHref,
}: {
  columns: Column<T>[]
  rows: T[]
  rowKey: (row: T) => string
  /** Shown instead of the table when there are no rows. */
  empty?: ReactNode
  className?: string
  /** Makes a row a link to the returned href. Implemented as a stretched link
      inside the primary cell, so the markup stays a valid table and no client
      `useRouter` is needed. Cells marked `interactive` sit above it. Return null
      or undefined for a row that should NOT be a link — so a table can linkify
      only some of its rows (e.g. only the aggregated "Herbs" row drills down). */
  rowHref?: (row: T) => string | null | undefined
}) {
  if (rows.length === 0 && empty) return <>{empty}</>

  const primary = columns.find((c) => c.primary) ?? columns[0]
  const rest = columns.filter((c) => c !== primary && !c.hideOnMobile)

  return (
    <div className={className}>
      {/* ── Desktop: a real table ─────────────────────────────────────────── */}
      <div className="hidden sm:block overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-surface-sunken">
              {columns.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  className={cn(
                    "px-3 py-2 text-xs font-bold uppercase tracking-wider text-ink-muted whitespace-nowrap",
                    c.align === "right" ? "text-right" : "text-left",
                  )}
                >
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline">
            {rows.map((row) => {
              const href = rowHref?.(row)
              return (
              <tr
                key={rowKey(row)}
                className="hover:bg-surface-sunken/60 transition-colors"
              >
                {columns.map((c) => {
                  // Only the primary cell of a linked row navigates. The click target
                  // is the <a> itself (a block that carries the cell padding), NOT a
                  // stretched overlay anchored to the <tr>/<td>: position:relative on a
                  // table row is not a reliable containing block (Safari ignores it), so
                  // an inset-0 overlay escaped the row and turned a large slab of the
                  // page into a link to whichever linked row painted last — which is why
                  // clicks anywhere landed on the last material (Gloves / Caramel).
                  const cellHref = c === primary ? href : null
                  return (
                  <td
                    key={c.key}
                    className={cn(
                      "text-ink-secondary",
                      cellHref ? "p-0" : "px-3 py-2.5",
                      c.align === "right" ? "text-right" : "text-left",
                      c.numeric && "tnum",
                      c.interactive && "relative z-10 w-px",
                    )}
                  >
                    {cellHref ? (
                      <Link
                        href={cellHref}
                        className="block px-3 py-2.5 cursor-pointer hover:text-brand transition-colors"
                      >
                        {c.cell(row)}
                      </Link>
                    ) : (
                      c.cell(row)
                    )}
                  </td>
                  )
                })}
              </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* ── Mobile: one card per row ──────────────────────────────────────── */}
      <ul className="sm:hidden divide-y divide-hairline">
        {rows.map((row) => {
          const href = rowHref?.(row)
          return (
          <li key={rowKey(row)} className={cn("px-4 py-3", href && "relative")}>
            <div className="font-bold text-ink-primary break-words">
              {href ? (
                <Link href={href} className="after:absolute after:inset-0">
                  {primary.cell(row)}
                </Link>
              ) : (
                primary.cell(row)
              )}
            </div>
            {/* Values sit directly under their labels. Cells are written for the
                desktop table, where a numeric column right-aligns (`items-end`,
                `text-right`); reused here unchanged, a figure floated to the far side
                of its half of the card, away from its own label, which made every
                card look wider and emptier than it was (screenshots, 2026-12). The
                arbitrary variants out-specify those classes inside the card only. */}
            <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 [&_.items-end]:items-start [&_.text-right]:text-left [&_.justify-end]:justify-start">
              {rest.map((c) => (
                <div key={c.key} className={cn("min-w-0", c.interactive && "relative z-10")}>
                  {/* NOT truncated. `truncate` implies white-space: nowrap, which on a
                      360px phone clipped both the header and — worse — any cell that
                      stacks two lines (a figure plus its unit, or "1 day of data"):
                      the lines collapsed onto one and ran out of the card. Wrapping
                      makes the card taller, which is free; clipped data is not. */}
                  <dt className="text-xs font-semibold text-ink-muted break-words">
                    {c.header}
                  </dt>
                  <dd className={cn("text-sm text-ink-secondary break-words", c.numeric && "tnum")}>
                    {c.cell(row)}
                  </dd>
                </div>
              ))}
            </dl>
          </li>
          )
        })}
      </ul>
    </div>
  )
}
