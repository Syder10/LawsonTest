import type { ButtonHTMLAttributes, ReactNode } from "react"
import { cn } from "@/lib/utils"
import { SHIFT_STYLE } from "./shift"

// ============================================================================
// ToggleChip — a pressed/unpressed filter pill ("All", "Critical", "7 days").
//
// There were ~40 hand-spelled copies of this across the stock page, the stock home
// and the four manager pivot tables, each with its own padding (py-1 / py-1.5),
// its own transition (mostly `transition-all`) and NO pressed state for assistive
// tech: a screen reader could not tell which filter was on.
//
// Tones: status filters take the status *subtle* fill + ink + a border when pressed,
// never the solid status hue. The solid fills failed in dark mode — `bg-warning
// text-ink-primary` put near-white ink on amber — and a row of solid red/amber/green
// pills reads as alarms, not as filters.
//
// 44px tall on phones (the app's touch floor), 36px from `sm` where a mouse is the
// likely pointer and the pivot toolbars need the density.
// ============================================================================

type Tone = "brand" | "critical" | "warning" | "good" | "bitters" | "ginger" | "morning" | "afternoon" | "night"

const PRESSED: Record<Tone, string> = {
  brand: "bg-brand-solid text-brand-ink border-brand-solid",
  critical: "bg-critical-subtle text-critical-ink border-critical/50",
  warning: "bg-warning-subtle text-warning-ink border-warning/60",
  good: "bg-good-subtle text-good-ink border-good/50",
  // Product filters, matching the chart series and Chip, so a pressed "Bitters"
  // filter and a Bitters bar are visibly the same thing.
  bitters: "bg-series-bitters/10 text-series-bitters border-series-bitters/60",
  ginger: "bg-series-ginger/10 text-series-ginger border-series-ginger/60",
  // Shift filters, in the shift colours (./shift).
  morning: SHIFT_STYLE.Morning.pressed,
  afternoon: SHIFT_STYLE.Afternoon.pressed,
  night: SHIFT_STYLE.Night.pressed,
}

export function ToggleChip({
  pressed,
  tone = "brand",
  icon,
  children,
  className,
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-pressed"> & {
  pressed: boolean
  tone?: Tone
  icon?: ReactNode
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      {...props}
      className={cn(
        "inline-flex min-h-11 sm:min-h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold select-none",
        "transition-[background-color,border-color,color,transform] duration-[var(--dur-press)] ease-[var(--ease-out)] active:scale-[0.97]",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40",
        "disabled:opacity-50 disabled:pointer-events-none",
        pressed
          ? PRESSED[tone]
          : "bg-surface-card border-hairline text-ink-secondary hover:border-line-strong hover:text-ink-primary",
        className,
      )}
    >
      {icon && <span className="shrink-0 [&_svg]:h-3.5 [&_svg]:w-3.5" aria-hidden="true">{icon}</span>}
      {children}
    </button>
  )
}
