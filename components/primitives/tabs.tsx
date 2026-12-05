"use client"

import { useRef, type KeyboardEvent, type ReactNode } from "react"
import { cn } from "@/lib/utils"

// ============================================================================
// Tabs — a real tablist, not a row of buttons that happen to look like tabs.
//
// Replaces the stock page's hand-rolled tabs, which had no role/aria-selected (a
// screen reader heard four unrelated buttons) and switched through
// <AnimatePresence mode="wait">: the old panel faded out for 200ms BEFORE the new
// one faded in, so every switch cost ~400ms on a screen used all day. The underline
// slid between tabs with framer's layoutId, a main-thread layout animation that
// drops frames exactly when it runs — while the new tab's data is rendering.
//
// Now: the switch is instant and the underline simply moves. Tabs are clicked tens
// of times a day; at that frequency motion is a delay, not feedback. The colour
// change on the label is the feedback.
//
// Automatic activation: arrow keys move focus AND select, which is right when a
// panel is already loaded (all of these are — they are client-side views of one
// fetch). Home/End jump to the ends.
// ============================================================================

export interface TabItem<K extends string> {
  key: K
  label: ReactNode
  icon?: ReactNode
  /** Small trailing figure, e.g. a row count. */
  count?: ReactNode
}

export const tabId = (base: string, key: string) => `${base}-tab-${key}`
export const panelId = (base: string, key: string) => `${base}-panel-${key}`

/** Spread onto the element holding a tab's content. */
export function tabPanelProps(base: string, key: string) {
  return { role: "tabpanel" as const, id: panelId(base, key), "aria-labelledby": tabId(base, key), tabIndex: 0 }
}

export function Tabs<K extends string>({
  items,
  value,
  onChange,
  label,
  idBase,
  className,
}: {
  items: TabItem<K>[]
  value: K
  onChange: (key: K) => void
  /** Accessible name for the tablist, e.g. "Stock views". */
  label: string
  /** Prefix for the tab and panel ids; pair with tabPanelProps(idBase, key). */
  idBase: string
  className?: string
}) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = items.findIndex((t) => t.key === value)
    const next =
      e.key === "ArrowRight" ? (i + 1) % items.length
      : e.key === "ArrowLeft" ? (i - 1 + items.length) % items.length
      : e.key === "Home" ? 0
      : e.key === "End" ? items.length - 1
      : null
    if (next === null) return
    e.preventDefault()
    const key = items[next].key
    onChange(key)
    refs.current[key]?.focus()
  }

  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      // Wraps rather than scrolling sideways. Icons drop below `sm` and padding tightens,
      // so four tabs take two rows on a 390px phone instead of three (screenshot, 2026-12);
      // a horizontally scrolling strip would hide tabs nobody discovers.
      className={cn("flex flex-wrap gap-x-1 border-b border-hairline", className)}
    >
      {items.map((t) => {
        const selected = t.key === value
        return (
          <button
            key={t.key}
            ref={(el) => {
              refs.current[t.key] = el
            }}
            type="button"
            role="tab"
            id={tabId(idBase, t.key)}
            aria-selected={selected}
            aria-controls={panelId(idBase, t.key)}
            // Roving tabindex: Tab enters the list once, arrows move within it.
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(t.key)}
            className={cn(
              "relative -mb-px flex min-h-11 items-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 text-sm font-semibold transition-colors",
              "rounded-t-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40",
              // The underline is a 2px rule on the selected tab's own bottom edge,
              // overlapping the list's hairline so the two never read as separate lines.
              "after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:transition-colors",
              selected
                ? "text-ink-primary after:bg-brand"
                : "text-ink-secondary hover:text-ink-primary after:bg-transparent",
            )}
          >
            {t.icon && (
              <span className={cn("hidden sm:inline-flex shrink-0 [&_svg]:h-4 [&_svg]:w-4", selected ? "text-brand" : "text-ink-muted")} aria-hidden="true">
                {t.icon}
              </span>
            )}
            {t.label}
            {t.count !== undefined && (
              <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-xs font-semibold text-ink-muted tnum">{t.count}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}
