"use client"

import { useCallback } from "react"
import { usePathname, useRouter } from "next/navigation"

// ============================================================================
// "Back" that always lands somewhere sensible.
//
// When the user arrived by navigating inside the app, Back is the browser's own
// back — it returns to exactly where they were, filters and scroll intact. When the
// page was opened directly (a bookmark, a shared link, a reload), there is no
// in-app page behind it and history.back() would leave the app or do nothing, so
// Back goes to the page's logical parent instead.
//
// document.referrer cannot tell these apart: client-side navigations in the App
// Router never update it. So the dashboard layout records each pathname it shows
// (recordNavigation) on a small stack in module state, which lives as long as the
// tab's JS does. Arriving at the page just below the top is read as a back step and
// pops, so the stack follows the browser's own back button and swipe too.
// ============================================================================

const visited: string[] = []

/** Call from the persistent dashboard layout whenever the pathname changes. */
export function recordNavigation(pathname: string) {
  const top = visited[visited.length - 1]
  if (top === pathname) return
  if (visited[visited.length - 2] === pathname) visited.pop() // a back step
  else visited.push(pathname)
}

/** Pages that exist, so a parent is never a 404 (/dashboard/stock/material is not a page). */
export const PAGES = new Set([
  "/dashboard",
  "/dashboard/admin/settings",
  "/dashboard/admin/users",
  "/dashboard/forms",
  "/dashboard/history",
  "/dashboard/procurement",
  "/dashboard/production",
  "/dashboard/profile",
  "/dashboard/qc",
  "/dashboard/qc/history",
  "/dashboard/qc/new",
  "/dashboard/qc/reports",
  "/dashboard/qc/reports/print",
  "/dashboard/qc/standards",
  "/dashboard/reports",
  "/dashboard/reports/matrix",
  "/dashboard/stock",
  "/dashboard/stock/dispatch",
  "/dashboard/stock/dispatch/new",
  "/dashboard/stock/distribution",
  "/dashboard/stock/donations",
  "/dashboard/stock/donations/new",
  "/dashboard/stock/herbs",
  "/dashboard/stock/monthly-report",
  "/dashboard/stock/packaging",
  "/dashboard/stock/procurement-report",
  "/dashboard/stock/receipts",
  "/dashboard/stock/returns",
  "/dashboard/stock/returns/new",
])

/** A record opened from a list that is not its URL's parent: /qc/[id] lives in the history. */
const DYNAMIC_PARENT: Record<string, string> = {
  "/dashboard/qc": "/dashboard/qc/history",
}

/** The nearest existing page above `pathname`; the dashboard home at worst. */
export function parentOf(pathname: string): string {
  const clean = pathname.replace(/\/+$/, "")
  const parts = clean.split("/")
  while (parts.length > 2) {
    parts.pop()
    const candidate = parts.join("/")
    // Only for dynamic children (a record id): /qc/new and /qc/history are real
    // pages and keep /qc as their parent.
    if (DYNAMIC_PARENT[candidate] && !PAGES.has(clean)) return DYNAMIC_PARENT[candidate]
    if (PAGES.has(candidate)) return candidate
  }
  return "/dashboard"
}

/** Go back within the app, or to the logical parent when there is nothing behind. */
export function useGoBack(fallback?: string) {
  const router = useRouter()
  const pathname = usePathname()
  return useCallback(() => {
    if (visited.length > 1) {
      router.back() // recordNavigation pops the stack when the previous page renders
    } else {
      // replace, not push: going "up" from a page opened directly should not leave
      // that page behind in history, or Back on the parent would bounce back to it.
      visited.length = 0
      router.replace(fallback ?? parentOf(pathname))
    }
  }, [router, pathname, fallback])
}
