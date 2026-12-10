import { Suspense } from 'react'
import type { BrandBreakdown } from './read-model'
import type { OfferInventory } from './offers'
import { OfferReport } from './offer-report'

export type OfferReads = Record<string, Promise<OfferInventory | null>>
type Props = {
  domain: string
  name: string
  report: BrandBreakdown | null
  timezone: string
}

export function ReportPanel({
  inventory,
  ...props
}: Props & { inventory?: Promise<OfferInventory | null> }) {
  if (!inventory) return <OfferReport {...props} inventory={null} />
  return (
    <Suspense fallback={<OfferReport {...props} inventory={null} loading />}>
      <ResolvedReport {...props} inventory={inventory} />
    </Suspense>
  )
}

async function ResolvedReport({
  inventory,
  ...props
}: Props & { inventory: Promise<OfferInventory | null> }) {
  const data = await inventory.catch(() => null)
  return <OfferReport {...props} inventory={data} />
}
