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

function validateManualHeader(values: unknown[][]) {
  const header = values[0] ?? []
  if (
    header[0] !== 'Website' ||
    header[4] !== 'Outcome' ||
    header[7] !== 'Brand domain' ||
    header[10] !== 'Brand fit'
  )
    throw Error('manual_signup_schema_invalid')
}

/** A manual review must not fall back to a stale legacy approval. */
export function manualSignupDomains(values: unknown[][]): Set<string> {
  validateManualHeader(values)
  return new Set(
    values
      .slice(1)
      .map((row) => websiteDomain(row[7]) || websiteDomain(row[0]))
      .filter(Boolean)
  )
}

/** The Sheet's explicit quality approval decides; signup status is tracking. */
export function manualSubscriptions(values: unknown[][]): ManualSubscription[] {
  validateManualHeader(values)
  const brands = new Map<string, ManualSubscription>()
  const blocked = new Set<string>()
  for (const row of values.slice(1)) {
    const domain = websiteDomain(row[7]) || websiteDomain(row[0])
    const name = String(row[0] ?? '')
      .trim()
      .slice(0, 120)
    const key = domain || name.toLowerCase()
    const rating = String(row[10] ?? '').trim()
    if (rating !== 'Exemplary emails') {
      // An unreviewed queue duplicate grants no approval and must not erase
      // an explicit review. Conflicting actual ratings still fail closed.
      if (rating) blocked.add(key)
      continue
    }
    if (!name) continue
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
  return [...brands]
    .filter(([key]) => !blocked.has(key))
    .map(([, brand]) => brand)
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
