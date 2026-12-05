"use client"

import { useEffect } from "react"
import { usePathname } from "next/navigation"
import { ChevronLeft } from "lucide-react"
import { recordNavigation, useGoBack } from "@/lib/nav-history"

// ============================================================================
// The one Back button, rendered by the dashboard layout above every page except
// the role's home. One place and one look, instead of the per-page back arrows
// that existed on six screens and were missing from the rest — on a phone, pages
// not in the four-tab bar (dispatch, returns, a material's ledger…) had no way back
// but the browser's own.
//
// It also records navigation for useGoBack (lib/nav-history), which is why it
// mounts on the home page too and simply renders nothing there.
// ============================================================================

export function BackLink() {
  const pathname = usePathname()
  const goBack = useGoBack()

  useEffect(() => {
    recordNavigation(pathname)
  }, [pathname])

  if (pathname === "/dashboard") return null

  return (
    <button
      type="button"
      onClick={goBack}
      className="-ml-2 mb-3 inline-flex min-h-11 items-center gap-0.5 rounded-lg pl-1 pr-3 text-sm font-semibold text-ink-secondary transition-[background-color,color,transform] duration-[var(--dur-press)] hover:bg-surface-sunken hover:text-ink-primary active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 print:hidden"
    >
      <ChevronLeft className="h-5 w-5" aria-hidden="true" />
      Back
    </button>
  )
}
