"use client"

import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { useGoBack } from "@/lib/nav-history"

// ============================================================================
// The bottom of an entry form: the submit button, and a way out.
//
// The stock forms (dispatch, returns, donations, receiving) and the QC form ended
// in a single full-width submit button. On a phone that left no visible way to
// abandon the form except the browser's own back, which supervisors and the stock
// office do not reliably reach for. Cancel goes back the same way the layout's
// Back button does (useGoBack): to where the user came from, or to the form's
// parent list if the page was opened directly.
//
// Phones: submit on top (the thumb's resting place is the bottom of the screen, and
// the primary action should not be the one nearest the edge to mis-tap), Cancel
// full-width below it. From `sm`: one row, Cancel beside the submit.
// ============================================================================

export function FormActions({
  children,
  onSubmit,
  type = "button",
  busy = false,
  cancelLabel = "Cancel",
}: {
  /** The submit button's label. */
  children: ReactNode
  /** For click-to-submit forms; omit with type="submit" inside a <form>. */
  onSubmit?: () => void
  type?: "button" | "submit"
  /** While saving: both buttons disabled, so a half-sent form is not abandoned. */
  busy?: boolean
  cancelLabel?: string
}) {
  const goBack = useGoBack()
  return (
    <div className="flex flex-col gap-2 sm:flex-row-reverse">
      <Button type={type} onClick={onSubmit} disabled={busy} className="h-14 w-full text-sm font-bold sm:flex-1">
        {children}
      </Button>
      <Button type="button" variant="outline" onClick={goBack} disabled={busy} className="h-12 w-full sm:h-14 sm:w-auto sm:px-6">
        {cancelLabel}
      </Button>
    </div>
  )
}
