import { Clock, CloudSun, Moon, Sun } from "lucide-react"
import { cn } from "@/lib/utils"

// ============================================================================
// Shift identity — the one place that says what Morning, Afternoon and Night look
// like. Colour AND icon: the hue is how the plant tells shifts apart at a glance,
// the icon keeps it readable for anyone who cannot rely on the hue. Tokens live in
// globals.css (--shift-*). Chip, ToggleChip, the pivot tables and the supervisor
// hero all read from here, so a shift looks the same everywhere.
// ============================================================================

export type ShiftName = "Morning" | "Afternoon" | "Night"

interface ShiftStyle {
  Icon: typeof Sun
  /** Icons and small marks. */
  mark: string
  /** Text and figures — contrast-safe on the card surfaces. */
  ink: string
  /** Chip: fill, text and border together. */
  chip: string
  /** Pressed filter chip. */
  pressed: string
}

export const SHIFT_STYLE: Record<ShiftName, ShiftStyle> = {
  Morning: {
    Icon: Sun,
    mark: "text-shift-morning",
    ink: "text-shift-morning-ink",
    chip: "bg-shift-morning-subtle text-shift-morning-ink border-shift-morning/30",
    pressed: "bg-shift-morning-subtle text-shift-morning-ink border-shift-morning/60",
  },
  Afternoon: {
    Icon: CloudSun,
    mark: "text-shift-afternoon",
    ink: "text-shift-afternoon-ink",
    chip: "bg-shift-afternoon-subtle text-shift-afternoon-ink border-shift-afternoon/30",
    pressed: "bg-shift-afternoon-subtle text-shift-afternoon-ink border-shift-afternoon/60",
  },
  Night: {
    Icon: Moon,
    mark: "text-shift-night",
    ink: "text-shift-night-ink",
    chip: "bg-shift-night-subtle text-shift-night-ink border-shift-night/30",
    pressed: "bg-shift-night-subtle text-shift-night-ink border-shift-night/60",
  },
}

/** Style for a shift name in any casing; undefined for anything else ("All", ""). */
export function shiftStyle(shift: string | null | undefined): ShiftStyle | undefined {
  if (!shift) return undefined
  const key = (shift.charAt(0).toUpperCase() + shift.slice(1).toLowerCase()) as ShiftName
  return SHIFT_STYLE[key]
}

/** The shift's icon in its own colour; a neutral clock for an unknown shift. */
export function ShiftIcon({ shift, className }: { shift: string | null | undefined; className?: string }) {
  const s = shiftStyle(shift)
  const Icon = s?.Icon ?? Clock
  return <Icon className={cn("h-3 w-3 shrink-0", s?.mark ?? "text-ink-muted", className)} aria-hidden="true" />
}
