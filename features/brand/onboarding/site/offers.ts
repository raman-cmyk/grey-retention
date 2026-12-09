import { discoverOffers } from '@/features/plan/offers/discovery'
import type { FindingInput } from '../findings'
import type { ReadPage } from './pages'

/** Source words, not a model summary: all incentives on every fetched page. */
export function siteOfferFindings(page: ReadPage): FindingInput[] {
  return discoverOffers(page.offerText ?? page.text).map((o) => ({
    topic: 'promotion',
    statement: o.terms,
    value: o.value,
    evidence: { url: page.url, quote: o.terms, page: page.kind },
    confidence: 1
  }))
}
