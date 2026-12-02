import { redirect } from "next/navigation"
import { requireDistribution } from "@/lib/auth/guards"
import { DistributionClient } from "./distribution-client"

export const dynamic = "force-dynamic"

// The Daily Distribution Analysis — the stock office only (DISTRIBUTION_ROLES).
// The route guards again; this keeps other roles from seeing an empty shell.
export default async function DistributionPage() {
  const auth = await requireDistribution()
  if (!auth.ok) redirect(auth.status === 401 ? "/login" : "/dashboard")
  return <DistributionClient />
}
