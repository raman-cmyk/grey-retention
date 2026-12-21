import type { Metadata } from 'next'
import { requireRequestContext } from '@/features/auth/application/request-context'
import {
  prepareInspiration,
  selectionOf
} from '@/features/competitors/inspiration/read-model'
import { uploadCopyOn } from '@/features/competitors/email-uploads/switch'
import { libraryScratchOn } from '@/features/email/build/scratch-switch'
import { InspirationScreen } from '@/features/competitors/inspiration/screen'
import { readCompetitorOffers } from '@/features/competitors/inspiration/offers-read'

export const metadata: Metadata = { title: 'Competitors' }
// Report generation bounds original reads and AI work; logos refresh separately.
export const maxDuration = 60

/**
 * Competitors (UI-INSa): replaces the old library of inspirations.
 * GROS-INS-002: ?source=niche lists the emails of brands like the store,
 * ?show=design or text one kind, and ?brand= one brand's. GROS-INS-003:
 * ?source=picks lists GROS's best picks, and ?shown= how many emails.
 */
export default async function InspirationPage({
  searchParams
}: {
  searchParams: Promise<{
    source?: string | string[]
    show?: string | string[]
    brand?: string | string[]
    shown?: string | string[]
    q?: string | string[]
    type?: string | string[]
    follow?: string | string[]
  }>
}) {
  const [context, params] = await Promise.all([
    requireRequestContext('client'),
    searchParams
  ])
  const { view, emails } = await prepareInspiration(
    context,
    selectionOf(params)
  )
  // Start evidence reads without holding up filters, navigation or the email gallery.
  const offerReports = Object.fromEntries(
    view.sections
      .filter((section) => section.total > 0)
      .map((section) => [
        section.domain,
        readCompetitorOffers(context.tenantId, section.domain).catch(() => null)
      ])
  )
  return (
    <InspirationScreen
      view={view}
      previews={emails}
      offerReports={offerReports}
      timezone={context.timezone}
      openBrandManager={params.follow === '1' && view.owner}
      uploads={uploadCopyOn(process.env)}
      library={libraryScratchOn(process.env)}
    />
  )
}
