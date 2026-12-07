"use client"

import { useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  ArrowLeftRight,
  ClipboardList,
  Factory,
  FileSpreadsheet,
  FileBarChart,
  FileText,
  FlaskConical,
  Gift,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  Leaf,
  ListChecks,
  PackagePlus,
  Sheet,
  ShieldCheck,
  Table2,
  Truck,
  User,
  Warehouse,
} from "lucide-react"
import { activeNavHref, type SideNavKey, type SideNavSection } from "@/lib/domain/roles"
import { cn } from "@/lib/utils"
import { SIDENAV_COLLAPSED_COOKIE } from "@/lib/ui-prefs"

// ============================================================================
// ERP-style left sidebar for the office roles (desktop, `md` and up). Phones keep
// the bottom tabs. Which roles get one, and what is in it, lives in lib/domain/roles.
//
// Plain and dense on purpose: grouped sections with small uppercase headings,
// one icon per row in the muted ink, and the active row marked by a brand rule
// at its left edge plus a subtle fill — the word and the position carry it, not
// colour alone. Rows are 44px tall, the app's touch-target floor.
// ============================================================================

const ICON: Record<SideNavKey, typeof Warehouse> = {
  home: LayoutDashboard,
  production: Factory,
  stock: Warehouse,
  herbs: Leaf,
  receive: PackagePlus,
  dispatch: Truck,
  returns: ArrowLeftRight,
  donations: Gift,
  matrix: Table2,
  reports: FileSpreadsheet,
  "monthly-report": FileText,
  "procurement-report": ClipboardList,
  distribution: Sheet,
  "packaging-analysis": Factory,
  "qc-new": FlaskConical,
  "qc-history": ListChecks,
  "qc-standards": ShieldCheck,
  "qc-reports": FileBarChart,
  profile: User,
}

// ── Collapse ─────────────────────────────────────────────────────────────────
// The rail is 64px: icons only, each still a 44px row. Labels stay in the
// accessibility tree (sr-only) and show as a tooltip on hover, so nothing becomes
// an unlabelled icon. Section headings become hairline dividers so the grouping
// survives. The choice is a cookie the layout reads on the server — the page renders
// collapsed from the first paint instead of flashing open.
//
// Width animates (200ms, the app's strong ease-out). Width is a layout property,
// normally avoided, but this runs a few times a day at most and the content beside
// it has to reflow anyway; a transform could not move the main column with it.
// Reduced motion drops it via the global rule in globals.css.

export function SideNav({
  sections,
  title,
  defaultCollapsed = false,
}: {
  sections: SideNavSection[]
  title: string
  /** From the cookie, read by the server layout. */
  defaultCollapsed?: boolean
}) {
  const pathname = usePathname()
  const active = activeNavHref(pathname, sections.flatMap((s) => s.items))
  const [collapsed, setCollapsed] = useState(defaultCollapsed)

  const toggle = () => {
    const next = !collapsed
    setCollapsed(next)
    // One year; path=/ so every dashboard page reads the same choice.
    document.cookie = `${SIDENAV_COLLAPSED_COOKIE}=${next ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`
  }

  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose

  return (
    <aside
      data-collapsed={collapsed || undefined}
      className={cn(
        "hidden md:flex print:hidden shrink-0 flex-col border-r border-hairline bg-surface-card sticky top-16 h-[calc(100dvh-4rem)] overflow-y-auto overflow-x-hidden",
        "transition-[width] duration-[var(--dur-base)] ease-[var(--ease-out)]",
        collapsed ? "w-16" : "w-60 lg:w-64",
      )}
    >
      <div className={cn("flex items-center pt-3 pb-1", collapsed ? "justify-center px-2" : "justify-between gap-2 pl-5 pr-2")}>
        {!collapsed && <p className="text-xs font-bold uppercase tracking-widest text-ink-muted">{title}</p>}
        <button
          type="button"
          onClick={toggle}
          aria-expanded={!collapsed}
          aria-controls="side-nav"
          aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
          title={collapsed ? "Expand navigation" : "Collapse navigation"}
          className="flex size-11 shrink-0 items-center justify-center rounded-lg text-ink-muted transition-[background-color,color,transform] duration-[var(--dur-press)] hover:bg-surface-sunken hover:text-ink-primary active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
        >
          <ToggleIcon className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <nav id="side-nav" aria-label={title} className={cn("flex-1 pb-6", collapsed ? "px-2" : "px-3")}>
        {sections.map((section) => (
          <div key={section.heading} className="mt-4 first:mt-2">
            {collapsed ? (
              <hr className="mx-2 mb-2 border-hairline" aria-hidden="true" />
            ) : (
              <p className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">{section.heading}</p>
            )}
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const Icon = ICON[item.key]
                const isActive = active === item.href
                return (
                  <li key={item.key}>
                    <Link
                      href={item.href}
                      aria-current={isActive ? "page" : undefined}
                      title={collapsed ? item.label : undefined}
                      className={cn(
                        "relative flex min-h-11 items-center rounded-lg text-sm font-medium transition-colors",
                        collapsed ? "justify-center px-0" : "gap-3 px-3",
                        isActive
                          ? "bg-brand-subtle text-brand-subtle-ink font-semibold"
                          : "text-ink-secondary hover:bg-surface-sunken hover:text-ink-primary",
                      )}
                    >
                      {isActive && (
                        <span className="absolute left-0 top-2 bottom-2 w-0.5 rounded-full bg-brand" aria-hidden="true" />
                      )}
                      <Icon className={cn("w-4 h-4 shrink-0", isActive ? "text-brand" : "text-ink-muted")} aria-hidden="true" />
                      <span className={collapsed ? "sr-only" : "break-words"}>{item.label}</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </nav>
    </aside>
  )
}
