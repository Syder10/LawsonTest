import { notFound, redirect } from "next/navigation"
import { requireStockRead } from "@/lib/auth/guards"
import { canSeeHerbs, canWriteStock } from "@/lib/domain/roles"
import { materialDescriptorForKey, herbDescriptor, parseHerbKey } from "@/lib/domain/stock-materials"
import { assembleMaterialDetail } from "@/lib/domain/material-detail"
import { ALL_TIME, ALL_TIME_FROM, DEFAULT_PRESET_FROM, isAllTime } from "@/lib/domain/date-window"
import { MaterialDetailClient } from "./material-detail-client"

// One material's full dated history, reached from the Stock dashboard row and the
// stock History index. Read for the whole stock-reading set; the Count write is
// gated on canWrite inside the client (and the RPC enforces it again).
export const dynamic = "force-dynamic"

const iso = (d: Date) => d.toISOString().slice(0, 10)
const todayIso = () => iso(new Date())

export default async function MaterialDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>
  searchParams: Promise<{ from?: string; to?: string }>
}) {
  const auth = await requireStockRead()
  if (!auth.ok) redirect("/dashboard")

  const { key } = await params
  let descriptor = materialDescriptorForKey(key)
  // A herb key ("herb:Lemon Grass") has no static descriptor; build one on demand,
  // but only after confirming the variant is a real herb_types row so an arbitrary
  // path segment cannot conjure an empty detail page.
  const herbVariant = descriptor ? null : parseHerbKey(key)
  // Herb stock is confidential to the Production Manager (0015): anyone else gets the
  // same 404 as a material that does not exist, not a hint that it does.
  if (herbVariant && !canSeeHerbs(auth.ctx.profile.role)) notFound()
  if (herbVariant) {
    const { data: herb } = await auth.ctx.supabase
      .from("herb_types")
      .select("name")
      .eq("name", herbVariant)
      .maybeSingle()
    if (herb) descriptor = herbDescriptor(herbVariant)
  }
  if (!descriptor) notFound()

  const isHerb = descriptor.variant !== null
  const { from: fromParam, to: toParam } = await searchParams
  const today = todayIso()
  const to = toParam || today
  // Herbs default to all time (their filings are sparse across variants); other
  // materials open on the month in progress (the 30-day default was retired with
  // the rolling presets, 2026-11-25). The all-time selection travels as an empty
  // `from`, so map it to the floor date for the query while handing the client the
  // sentinel, so the page never displays a sentinel date (it shows "All time").
  const fromSelection = fromParam === undefined ? (isHerb ? ALL_TIME : DEFAULT_PRESET_FROM()) : fromParam
  const queryFrom = isAllTime(fromSelection) ? ALL_TIME_FROM : fromSelection

  const detail = await assembleMaterialDetail(auth.ctx.supabase, descriptor, queryFrom, to, today)

  return (
    <MaterialDetailClient
      descriptor={descriptor}
      detail={detail}
      from={fromSelection}
      to={to}
      canWrite={canWriteStock(auth.ctx.profile.role)}
      backHref={isHerb ? "/dashboard/stock/herbs" : "/dashboard/stock"}
      backLabel={isHerb ? "Herbs" : "Stock and Material Level"}
    />
  )
}
