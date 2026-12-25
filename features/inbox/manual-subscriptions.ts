import { createHash } from 'node:crypto'

export type ManualSubscription = {
  id: string
  name: string
  domain: string
  senders: string[]
}
const domainPattern = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/
export function websiteDomain(value: unknown): string {
  const text = String(value ?? '')
    .trim()
    .toLowerCase()
  if (!text || /\s/.test(text)) return ''
  try {
    const host = new URL(
      text.includes('://') ? text : 'https://' + text
    ).hostname.replace(/^www\./, '')
    return domainPattern.test(host) && host.length <= 253 ? host : ''
  } catch {
    return ''
  }
}

/** Outcome admits a subscription; ratings never gate manual collection. */
export function manualSubscriptions(values: unknown[][]): ManualSubscription[] {
  const header = values[0] ?? []
  if (
    header[0] !== 'Website' ||
    header[4] !== 'Outcome' ||
    header[7] !== 'Brand domain'
  )
    throw Error('manual_signup_schema_invalid')
  const brands = new Map<string, ManualSubscription>()
  for (const row of values.slice(1)) {
    if (
      String(row[4] ?? '')
        .trim()
        .toLowerCase() !== 'subscribed'
    )
      continue
    const name = String(row[0] ?? '')
      .trim()
      .slice(0, 120)
    if (!name) continue
    const domain = websiteDomain(row[7]) || websiteDomain(row[0])
    const key = domain || name.toLowerCase()
    const senders = String(row[8] ?? '')
      .split(/[,;\s]+/)
      .map(websiteDomain)
      .filter(Boolean)
    const existing = brands.get(key)
    if (existing)
      existing.senders = [...new Set([...existing.senders, ...senders])]
    else
      brands.set(key, {
        id:
          'manual-brand-' +
          createHash('sha256').update(key).digest('hex').slice(0, 24),
        name,
        domain,
        senders
      })
  }
  return [...brands.values()]
}

/** Only unambiguous, explicit website or sender-domain mappings. */
export function manualBrandForSender(
  brands: ManualSubscription[],
  sender: string
) {
  const host = sender.toLowerCase().split('@').at(-1) ?? ''
  const matches = brands.filter(
    (b) =>
      b.domain &&
      [b.domain, ...b.senders].some((d) => host === d || host.endsWith('.' + d))
  )
  return matches.length === 1 ? matches[0] : undefined
}
