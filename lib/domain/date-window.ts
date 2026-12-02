// ============================================================================
// "All time" as a reporting-window selection.
//
// Every dashboard that filters by a date range offers an "All time" option. The
// pieces that make that work live here, declared once and imported on every
// surface, so the client state, the request it sends, and the label it shows can
// never drift apart (NFR-2).
//
// The design: client state holds the empty string for an all-time selection, so a
// native <input type="date"> renders empty (no lower bound). The API routes read
//   searchParams.get("from") || <their own default window>
// so sending an empty string would wrongly fall through to that default. requestFrom()
// translates the empty selection to a floor date only when building the request URL,
// and the UI shows the ALL_TIME_LABEL in place of a day count so no floor date or
// sentinel is ever displayed to a user.
//
// The burn-rate / days-left projections are unaffected: they measure over the span
// of dates that actually recorded usage (see usageSpanOperatingDays), not over the
// raw window, so an all-time window does not read empty early days as zero usage.
// ============================================================================

/** The value client date state holds for an all-time selection (empty native input). */
export const ALL_TIME = ""

/**
 * Floor date sent to the API for an all-time window. A lower BOUND that predates any
 * record the system holds, chosen only so `.gte("date", ALL_TIME_FROM)` returns every
 * row. Not a business figure and not the date the plant opened.
 */
export const ALL_TIME_FROM = "2000-01-01"

/** Shown wherever an all-time window is active, in place of a day count. */
export const ALL_TIME_LABEL = "All time"

/** True when `from` is the all-time selection. */
export function isAllTime(from: string): boolean {
  return from === ALL_TIME
}

/**
 * The `from` value to put on a request URL: the floor date for an all-time selection,
 * the chosen date otherwise. This is what makes "all time" actually fetch all time
 * rather than the route's built-in default window.
 */
export function requestFrom(from: string): string {
  return isAllTime(from) ? ALL_TIME_FROM : from
}

/**
 * The default usage window of the stock reports: the last 30 calendar days,
 * inclusive of the end date. /api/procurement/report falls back to it when no
 * `from` is sent, and the printed procurement report asks for the same window
 * ending on its report date, so the two always measure "used" over the same span.
 */
export const DEFAULT_USAGE_WINDOW_DAYS = 30

/** First date of a `days`-long window ending on `toISO` (UTC calendar arithmetic, no drift). */
export function windowStart(toISO: string, days: number = DEFAULT_USAGE_WINDOW_DAYS): string {
  const [y, m, d] = toISO.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, d - (days - 1))).toISOString().slice(0, 10)
}

// ============================================================================
// The date presets every movement and ledger screen offers: All time and This
// month, beside the custom from/to range. The rolling 7/30/90-day presets were
// retired (2026-11-25) — the business reads stock by calendar month. Declared once
// so Dispatch, Product returns, Donations and the ledgers cannot drift apart.
// ============================================================================

/** First day of the calendar month `now` falls in (UTC), YYYY-MM-DD. */
export function monthStart(now: Date = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10)
}

export interface DatePreset {
  label: string
  /** The `from` selection this preset sets; `to` is always today. */
  from: (now?: Date) => string
}

export const DATE_PRESETS: readonly DatePreset[] = [
  { label: "All time", from: () => ALL_TIME },
  { label: "This month", from: (now = new Date()) => monthStart(now) },
]

/** The preset the screens open on: the month in progress. */
export const DEFAULT_PRESET_FROM = (now: Date = new Date()): string => monthStart(now)
