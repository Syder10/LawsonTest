"use client"

import { useCallback, useEffect, useRef } from "react"

// ============================================================================
// Let the phone's back button / back swipe close an overlay instead of leaving the
// page underneath it.
//
// A full-screen drawer on a phone looks like a page, so people press back to leave
// it — and without this, back left the whole dashboard and lost their filters.
// While the overlay is open it owns one history entry (same URL, so nothing else
// in the app notices); a browser back pops that entry and closes the overlay.
//
// Closing from inside the overlay (its Back button, Escape, the backdrop) must pop
// the same entry, or a stray one would be left behind and the next real back would
// appear to do nothing. So every close goes through `requestClose`, which steps
// history back and lets the popstate handler do the closing — one path for all.
//
// history.state is spread when pushing: the App Router keeps its own tree in it,
// and an entry without that makes Next fall back to a full reload on popstate.
// ============================================================================

export function useCloseOnBack(open: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose)
  const pushed = useRef(false)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) return
    window.history.pushState({ ...window.history.state, __overlay: true }, "")
    pushed.current = true
    const onPop = () => {
      pushed.current = false
      onCloseRef.current()
    }
    window.addEventListener("popstate", onPop)
    return () => window.removeEventListener("popstate", onPop)
  }, [open])

  return useCallback(() => {
    if (pushed.current) {
      // Cleared BEFORE stepping back: history.back() is asynchronous, so a second
      // close request in the meantime (a double tap on Close, Escape plus a backdrop
      // click) would otherwise see the entry as still ours and step back AGAIN —
      // straight off the page. Found by firing two close requests back to back.
      pushed.current = false
      window.history.back() // popstate → onClose
    } else {
      onCloseRef.current()
    }
  }, [])
}
