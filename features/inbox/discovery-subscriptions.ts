import type { ObserverCatalog } from './observer-sheet'
import type { ManualSubscription } from './manual-subscriptions'

/** The catalog has already applied human ratings and downgrade precedence.
 * Sender aliases come only from explicit Sheet mappings, never inferred from
 * a shared delivery service or a newsletter's display name. */
export function discoverySubscriptions(
  catalog?: ObserverCatalog
): ManualSubscription[] {
  return (catalog?.brands ?? [])
    .map((brand) => {
      const manual = catalog?.manual?.find(
        (row) => row.domain === brand.domain && brand.domain
      )
      return (
        manual ?? { ...brand, name: brand.name ?? brand.domain, senders: [] }
      )
    })
    .filter((brand) => !!brand.domain)
}

/** Gmail dots, plus-tags and googlemail aliases still address this collector. */
export function isCollectorRecipient(address: string, user: string): boolean {
  const canonical = (value: string) => {
    const parts = value.toLowerCase().split('@')
    if (parts.length !== 2) return ''
    return (
      parts[0].split('+')[0].replace(/\./g, '') +
      '@' +
      parts[1].replace(/^googlemail\.com$/, 'gmail.com')
    )
  }
  return !!canonical(user) && canonical(address) === canonical(user)
}
