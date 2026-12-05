import type { ReactNode } from "react"
import { cn } from "@/lib/utils"
import { PageTitle, Subtle } from "./text"

// ============================================================================
// PageHeader — title, supporting line, optional actions.
//
// No back link here any more. Back is the layout's job (components/features/
// shared/back-link): one button, in one place, on every page but the role's home,
// that returns to where the user actually came from. The per-page arrow this
// carried existed on six screens, pointed at hard-coded parents, and was missing
// from the rest — two back buttons on one page was the other failure.
// ============================================================================

export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  className?: string
}) {
  return (
    // STACKS ON MOBILE. Side by side, the actions are `shrink-0` while the title block
    // is `min-w-0`, so a header with three buttons (the stock page has "New count",
    // "Log receipt" and "Refresh" — ~330px together) squeezed the title to a few pixels
    // and "Stock levels" wrapped one letter per line. Below `sm` the title gets the full
    // width and the buttons wrap underneath it.
    <div className={cn("flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4", className)}>
      <div className="min-w-0">
        <PageTitle>{title}</PageTitle>
        {description && <Subtle className="mt-1">{description}</Subtle>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 sm:shrink-0">{actions}</div>}
    </div>
  )
}
