import { cn } from "@/lib/utils"

// ============================================================================
// LiveIndicator — "these figures are current", and honest about it.
//
// Shown only beside data that really refreshes on its own (the caller polls). It
// says when the figures last arrived, so "live" is checkable, and it changes to
// "Offline" when a refresh fails rather than claiming freshness it no longer has.
//
// Motion: the dot gives ONE soft pulse each time new figures land (`pulseKey`
// changes → the ring remounts and plays once). Not an endless ping: a looping
// animation on a screen kept open all shift pulls the eye forever and stops meaning
// anything; a single pulse says "that just updated". Under reduced motion the
// global rule in globals.css stops it, and the dot and words still carry the state.
// ============================================================================

export function LiveIndicator({
  updatedAt,
  offline = false,
  pulseKey,
  className,
}: {
  /** When the figures last arrived (client clock). Null before the first load. */
  updatedAt: Date | null
  /** The most recent refresh failed; the figures shown are the last good ones. */
  offline?: boolean
  /** Changes on every successful refresh, replaying the one-shot pulse. */
  pulseKey: number
  className?: string
}) {
  const time = updatedAt?.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold",
        offline ? "border-hairline bg-surface-sunken text-ink-muted" : "border-good/30 bg-good-subtle text-good-ink",
        className,
      )}
    >
      <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
        {!offline && pulseKey > 0 && (
          <span key={pulseKey} className="absolute inset-0 rounded-full bg-good animate-live-pulse" />
        )}
        <span className={cn("relative h-2 w-2 rounded-full", offline ? "bg-ink-muted" : "bg-good")} />
      </span>
      {offline ? "Offline" : "Live"}
      {time && (
        <span className="font-medium opacity-80">
          · {offline ? "last updated" : "updated"} {time}
        </span>
      )}
    </span>
  )
}
