import { emailOffers } from '@/features/competitors/inspiration/offers'

export const promotionKinds = [
  'amount',
  'shipping',
  'gift',
  'bundle',
  'bogo',
  'multibuy',
  'subscription',
  'loyalty',
  'referral',
  'signup',
  'sale',
  'code'
] as const

export type DiscoveredOffer = {
  key: string
  kind: string
  label: string
  code: string | null
  terms: string
  value: Record<string, unknown>
}

const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()
const currency: Record<string, string> = { '£': 'GBP', '€': 'EUR' }

/** Explicit incentives only. Keep the source wording, including qualifications. */
export function discoverOffers(
  text: string,
  storeCurrency?: string
): DiscoveredOffer[] {
  const lines = text
    .slice(0, 90_000)
    .split(/\n|\s·\s/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  const found = new Map<string, DiscoveredOffer>()
  const continued = new Set<number>()
  for (const [i, line] of lines.entries()) {
    if (continued.has(i)) continue
    const before = found.size
    let attached = 0
    // HTML often puts a threshold or code in the next element. Only attach
    // continuation lines, never the next unrelated promotion or product.
    let terms = line
    for (const next of lines.slice(i + 1, i + 3)) {
      if (
        !/^(?:on orders?\b|orders? (?:over|above|of)\b|over [$£€]|use (?:the )?code\b|with (?:the )?code\b|for (?:your first|new customers|members)\b|excludes?\b|cannot be combined\b|ends?\b|valid\b|until\b)/i.test(
          next
        )
      )
        break
      if ((terms + ' ' + next).length > 300) break
      terms += ' ' + next
      attached++
    }
    // Do not shorten a long sentence into an unconditional promise.
    if (terms.length > 300 || /\{[%{]|[%}]\}|@[\w.-]+\./.test(terms)) continue
    if (
      /\b(?:no|not|without) (?:free |any )?(?:shipping|discounts?|offers?|gifts?)\b|\b(?:offer|promotion|discount) (?:has )?(?:ended|expired)\b/i.test(
        terms
      )
    )
      continue
    const extra: [string, RegExp, string][] = [
      [
        'subscription',
        /\bsubscri(?:be|ption).{0,30}(?:save|off|discount)|\bsubscribe\s*(?:&|and)\s*save\b/i,
        'Subscribe and save'
      ],
      [
        'bundle',
        /\b(?:bundle|kit|set)\s*(?:&|and)\s*save\b|\bsave.{0,30}\b(?:bundle|kit|set)s?\b|\bbundle (?:deal|discount|offer)\b/i,
        'Bundle offer'
      ],
      [
        'loyalty',
        /\b(?:earn|double|triple|bonus|[2-9]x)\s+(?:\d+\s+)?(?:rewards?\s+)?points\b|\b(?:loyalty|rewards?)\s+(?:discount|credit|offer)\b/i,
        'Rewards offer'
      ],
      [
        'referral',
        /\brefer (?:a|your) friend\b|\bgive\s+[$£€]\d+.{0,30}\bget\s+[$£€]\d+/i,
        'Referral offer'
      ],
      [
        'signup',
        /\b(?:sign up|join|subscribe).{0,40}(?:discount|off|save|gift)|\b(?:first order|welcome) (?:discount|offer|gift)\b/i,
        'Signup offer'
      ],
      [
        'sale',
        /\b(?:sitewide|flash|seasonal|clearance|outlet) sale\b/i,
        'Sale'
      ],
      [
        'shipping',
        /\bfree (?:standard |express |worldwide |domestic )?(?:shipping|delivery)\b/i,
        'Free shipping'
      ]
    ]
    const matches = emailOffers({ subject: '', text: terms }).filter(
      (o) => o.kind !== 'price'
    )
    for (const o of matches) {
      let kind: string = o.kind
      const value: Record<string, unknown> = {}
      if (kind === 'percent') {
        const percent = Number(/(\d+(?:\.\d+)?)%/.exec(o.label)?.[1])
        if (!Number.isInteger(percent) || percent < 1 || percent > 90) continue
        value.kind = 'percent_off'
        value.percent = percent
      } else if (kind === 'amount') {
        const amount = /([$£€])(\d+(?:\.\d+)?)/.exec(o.label)
        if (!amount || Number(amount[2]) <= 0) continue
        const explicit =
          /\b(USD|CAD|AUD|NZD|SGD|HKD)\b|\b(US|CA|AU|NZ|SG|HK)\$/i.exec(terms)
        const dollars: Record<string, string> = {
          US: 'USD',
          CA: 'CAD',
          AU: 'AUD',
          NZ: 'NZD',
          SG: 'SGD',
          HK: 'HKD'
        }
        const unit =
          currency[amount[1]!] ??
          (explicit
            ? (explicit[1]?.toUpperCase() ??
              dollars[explicit[2]!.toUpperCase()])
            : storeCurrency)
        // A bare dollar sign cannot establish USD (many stores use dollars).
        if (unit && /^[A-Z]{3}$/.test(unit)) {
          value.kind = 'amount_off'
          value.amount = Number(amount[2])
          value.currency = unit
        } else value.kind = 'amount'
      } else {
        value.kind = kind
      }
      const primary = extra.find(
        ([k, regex]) =>
          ['subscription', 'signup', 'referral', 'loyalty'].includes(k) &&
          regex.test(terms)
      )
      if (primary && ['percent', 'amount', 'code'].includes(kind))
        kind = primary[0]
      const scope =
        /\b(?:first order|first purchase|new customers?|members only|sitewide|selected (?:items|products|styles)|subscription|subscribers only)\b/gi
      const conditions = [...terms.matchAll(scope)]
        .map((m) => normalize(m[0]))
        .sort()
      const thresholds = [
        ...terms.matchAll(
          /(?:over|above|spend|orders? (?:of|from))\s*[$£€]\s*\d+(?:\.\d{1,2})?|[$£€]\s*\d+(?:\.\d{1,2})?\s*\+/gi
        )
      ].map((m) => normalize(m[0]))
      const restrictions = [
        ...terms.matchAll(
          /\b(?:excludes?|not valid|valid only|cannot be combined|ends?|until|valid through|for (?:US|UK|EU|Canadian|Australian)\b)[^.!?]*/gi
        )
      ].map((m) => normalize(m[0]))
      // Shipping with different destinations and gifts of different products
      // remain separate; their short labels alone do not identify the deal.
      const specific = ['shipping', 'gift', 'bogo', 'multibuy'].includes(kind)
        ? normalize(terms)
        : [
            ...conditions,
            ...thresholds,
            ...restrictions,
            o.condition ?? ''
          ].join('|')
      const key = [
        kind,
        normalize(o.label),
        o.code ?? '',
        value.currency ?? '',
        specific
      ].join('|')
      if (!found.has(key))
        found.set(key, {
          key,
          kind,
          label: o.label,
          code: o.code,
          terms,
          value
        })
    }
    for (const [kind, regex, label] of extra) {
      if (!regex.test(terms)) continue
      if (
        matches.some((o) => o.kind === kind) ||
        (['subscription', 'signup', 'referral'].includes(kind) &&
          matches.some((o) => ['percent', 'amount', 'code'].includes(o.kind)))
      )
        continue
      const key = [kind, normalize(terms)].join('|')
      if (!found.has(key))
        found.set(key, { key, kind, label, code: null, terms, value: { kind } })
    }
    if (found.size > before)
      for (let n = 1; n <= attached; n++) continued.add(i + n)
  }
  return [...found.values()].slice(0, 100)
}
