// Per-viewer UI preferences kept in cookies, so the server renders the right state
// on the first paint (localStorage is only readable after hydration, which would
// flash the default first).
//
// A plain module, not part of a "use client" file: the dashboard layout (a server
// component) reads these names, and exports of a client module reach the server as
// client references, not values.

/** "1" when the desktop sidebar is collapsed to its icon rail. */
export const SIDENAV_COLLAPSED_COOKIE = "sidenav-collapsed"
