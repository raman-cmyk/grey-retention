import { codeOf, type Offer } from '@/features/competitors/inbox/facts'
import type { BreakdownEmail } from './breakdown'
import { parse, type DefaultTreeAdapterTypes as Tree } from 'parse5'

export function offerImageDescriptions(html: string): string[] {
  const out: string[] = []
  const visit = (node: Tree.Node, depth: number) => {
    if (depth > 200) return
    if ('tagName' in node) {
      const attr = (name: string) =>
        node.attrs.find((a) => a.name === name)?.value ?? ''
      if (
        ['head', 'script', 'style', 'noscript'].includes(node.tagName) ||
        /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attr('style'))
      )
        return
      if (
        node.tagName === 'img' &&
        ![attr('width'), attr('height')].some(
          (v) => /^\d+$/.test(v) && Number(v) <= 3
        )
      ) {
        const alt = attr('alt').trim()
        if (alt) out.push(alt.slice(0, 1000))
      }
    }
    if ('childNodes' in node)
      for (const child of node.childNodes) visit(child, depth + 1)
  }
  visit(parse(html.slice(0, 2_000_000)), 0)
  return out.slice(0, 100)
}

export type DetectedOffer = {
  key: string
  kind:
    | 'percent'
    | 'amount'
    | 'shipping'
    | 'gift'
    | 'bogo'
    | 'multibuy'
    | 'price'
    | 'code'
  label: string
  code: string | null
  condition: string | null
  snippet: string
}
export type OfferEvidence = {
  id: string
  subject: string
  at: string
  snippet: string
}
export type ObservedOffer = DetectedOffer & {
  emails: number
  firstSeen: string
  lastSeen: string
  sources: OfferEvidence[]
}
export type OfferInventory = {
  windowDays: number
  emails: number
  offerEmails: number
  subjectOnly: number
  offers: ObservedOffer[]
  capped: boolean
}

/** Every explicit offer in readable email content; never infer a deal from a bare price. */
export function emailOffers(input: {
  subject: string
  preview?: string | null
  text?: string
  imageDescriptions?: string[]
  stored?: Offer
}): DetectedOffer[] {
  const text = [
    input.subject,
    input.preview,
    input.text,
    ...(input.imageDescriptions ?? [])
  ]
    .filter(Boolean)
    .join(' · ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40_000)
  const found = new Map<string, DetectedOffer>()
  const add = (
    kind: DetectedOffer['kind'],
    label: string,
    at: number,
    length: number
  ) => {
    const context = text.slice(Math.max(0, at - 65), at + length + 100)
    const codeKinds = ['percent', 'amount', 'bogo', 'code']
    const code = codeKinds.includes(kind)
      ? (codeOf(context) ??
        (input.stored?.kind === kind ? input.stored.code : null))
      : null
    const scope =
      /\b(sitewide|storewide|everything|selected (?:items|styles|products)|first order)\b/i.exec(
        context
      )?.[0]
    const eligibility =
      text.slice(at, at + length + 100).split(/(?<!\d)[.!?]|·/)[0] ?? ''
    const minimum =
      /(?:over|above|orders? (?:of|from)|on orders?)\s*([$£€]\s*\d+(?:\.\d{1,2})?)|([$£€]\s*\d+(?:\.\d{1,2})?)\s*\+/i.exec(
        eligibility
      )
    const condition =
      ['shipping', 'gift'].includes(kind) && minimum
        ? `Order threshold ${(minimum[1] ?? minimum[2])!.replace(/\s+/g, '').replace(/\d+(?:\.\d{1,2})?/, (n) => String(Number(n)))}`
        : ['percent', 'amount', 'bogo'].includes(kind)
          ? (scope
              ?.toLowerCase()
              .replace('everything', 'sitewide')
              .replace('storewide', 'sitewide') ?? null)
          : null
    const key = [kind, label.toLowerCase(), code ?? '', condition ?? ''].join(
      '|'
    )
    if (!found.has(key))
      found.set(key, {
        key,
        kind,
        label,
        code,
        condition,
        snippet: context.trim().slice(0, 190)
      })
  }
  const patterns: {
    kind: DetectedOffer['kind']
    regex: RegExp
    label: (m: RegExpMatchArray) => string
  }[] = [
    {
      kind: 'percent',
      regex:
        /\b(?:(up to|extra|additional)\s+)?((?:100|\d{1,2})(?:\.\d{1,2})?)\s*%\s*(?:off|discount)|\bsave\s+(?:(up to)\s+)?((?:100|\d{1,2})(?:\.\d{1,2})?)\s*%/gi,
      label: (m) =>
        `${(m[1] ?? m[3]) ? `${(m[1] ?? m[3])!.replace(/^./, (c) => c.toUpperCase())} ` : ''}${m[2] ?? m[4]}% off`
    },
    {
      kind: 'amount',
      regex:
        /([$£€])\s*(\d+(?:\.\d{1,2})?)\s*off\b|\bsave\s+([$£€])\s*(\d+(?:\.\d{1,2})?)/gi,
      label: (m) => `${m[1] ?? m[3]}${m[2] ?? m[4]} off`
    },
    {
      kind: 'shipping',
      regex: /\bfree (?:shipping|delivery)\b/gi,
      label: () => 'Free shipping'
    },
    {
      kind: 'gift',
      regex:
        /\bfree gift(?:\s+with\s+(?:any\s+)?purchase)?\b|\bgift with (?:any )?purchase\b|\bgwp\b/gi,
      label: () => 'Free gift'
    },
    {
      kind: 'gift',
      regex:
        /\bfree\s+(?!shipping\b|delivery\b|returns?\b|gift\b)([a-z][a-z0-9 &-]{1,45}?)\s+(?:with|on)\s+(?:any\b|every\b|your\b|orders?\b|purchase\b)/gi,
      label: (m) =>
        `Free ${m[1]!
          .trim()
          .toLowerCase()
          .replace(/\bfull[ -]+size\b/g, 'full-size')}`
    },
    {
      kind: 'bogo',
      regex:
        /\b(?:buy one,? get one(?:\s+(?:free|\d{1,2}% off))?|bogo|b1g1|buy\s+\d{1,2},?\s+get\s+\d{1,2}(?!\s*%)(?:\s+free)?)\b/gi,
      label: (m) =>
        m[0]
          .replace(/^bogo$|^b1g1$/i, 'Buy one, get one')
          .replace(/^./, (c) => c.toUpperCase())
    },
    {
      kind: 'multibuy',
      regex: /\b(\d{1,2})\s+for\s+([$£€])\s*(\d+(?:\.\d{1,2})?)/gi,
      label: (m) => `${m[1]} for ${m[2]}${m[3]}`
    },
    {
      kind: 'price',
      regex:
        /\b(as low as|starting (?:at|from)|from|only|just)\s+([$£€])\s*(\d+(?:\.\d{1,2})?)/gi,
      label: (m) =>
        `${/^only$|^just$/i.test(m[1]!) ? 'Only' : 'From'} ${m[2]}${m[3]}`
    }
  ]
  for (const pattern of patterns)
    for (const match of text.matchAll(pattern.regex))
      add(pattern.kind, pattern.label(match), match.index!, match[0].length)
  // Older classified rows may retain a proven offer even when their body is unavailable.
  const stored = input.stored
  if (stored && stored.kind !== 'none') {
    const kind = stored.kind === 'free_shipping' ? 'shipping' : stored.kind
    if (!Array.from(found.values()).some((o) => o.kind === kind)) {
      const label =
        stored.kind === 'percent'
          ? stored.value === null
            ? 'Percentage discount'
            : `${stored.value}% off`
          : stored.kind === 'amount'
            ? stored.value === null
              ? 'Money off'
              : `${stored.value} off (currency not recorded)`
            : stored.kind === 'free_shipping'
              ? 'Free shipping'
              : stored.kind === 'gift'
                ? 'Free gift'
                : 'Buy one, get one'
      add(kind, label, 0, Math.min(text.length, 120))
    }
  }
  const code = codeOf(text)
  if (code && !found.size)
    add('code', `Code ${code}`, 0, Math.min(text.length, 120))
  // A subject often names the same offer without the code or eligibility in its body.
  // Keep the specific observation instead of counting that as a second distinct deal.
  const values = [...found.values()]
  return values.filter(
    (offer) =>
      !values.some(
        (other) =>
          other.key !== offer.key &&
          other.kind === offer.kind &&
          other.label === offer.label &&
          (offer.code === null || offer.code === other.code) &&
          (offer.condition === null || offer.condition === other.condition) &&
          ((offer.code === null && other.code !== null) ||
            (offer.condition === null && other.condition !== null))
      )
  )
}

/** Group by actual offer, once per email, retaining every supporting source. */
export function offerInventory(
  rows: readonly BreakdownEmail[],
  now: number
): OfferInventory {
  const valid = rows.filter(
    (e) =>
      Number.isFinite(Date.parse(e.receivedAt)) &&
      Date.parse(e.receivedAt) <= now
  )
  const windowDays = valid.some(
    (e) => Date.parse(e.receivedAt) >= now - 30 * 86400000
  )
    ? 30
    : 90
  const emails = valid.filter(
    (e) => Date.parse(e.receivedAt) >= now - windowDays * 86400000
  )
  const groups = new Map<string, ObservedOffer>()
  let offerEmails = 0
  for (const email of emails) {
    const offers = new Map((email.offers ?? []).map((o) => [o.key, o]))
    if (offers.size) offerEmails++
    for (const offer of offers.values()) {
      const existing = groups.get(offer.key)
      const at = new Date(email.receivedAt).toISOString()
      const row = existing ?? {
        ...offer,
        emails: 0,
        firstSeen: at,
        lastSeen: at,
        sources: []
      }
      if (row.sources.some((source) => source.id === email.id)) continue
      row.emails++
      if (at < row.firstSeen) row.firstSeen = at
      if (at > row.lastSeen) row.lastSeen = at
      row.sources.push({
        id: email.id,
        subject: email.subject.slice(0, 200),
        at,
        snippet: offer.snippet
      })
      groups.set(offer.key, row)
    }
  }
  return {
    windowDays,
    emails: emails.length,
    offerEmails,
    subjectOnly: emails.filter((e) => e.subjectOnly).length,
    offers: [...groups.values()].sort(
      (a, b) => b.emails - a.emails || b.lastSeen.localeCompare(a.lastSeen)
    ),
    capped: rows.length >= 500
  }
}
