import { createHash } from 'node:crypto'
import { z } from 'zod'
import {
  angleKey,
  angleKinds,
  angleProblem,
  kindInWords,
  nicheProblem,
  plainLine,
  type AngleKind
} from './words'
import { maxAds } from './ads-prompt'

/**
 * ANGLE-001: what the owner pasted from Claude. It is data from outside:
 * only the JSON is read, only its known fields are kept, every number is
 * checked and never filled in, and it must be about this workspace's own
 * brand. Nothing in it is ever run or followed.
 */
export const maxPasteChars = 40_000

/** The code in the prompt that ties an answer to one workspace. Not a secret. */
export const angleCode = (tenantId: string) =>
  `GR-${createHash('sha256').update(`angles:${tenantId}`).digest('hex').slice(0, 8)}`

const amount = z.number().finite().min(0).max(100_000_000).nullish()
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)))
const answer = z.object({
  gros: z.literal('angles-v1'),
  code: z.string().max(40),
  source: z.enum(['ads_manager', 'ads_library']),
  page: z.string().max(300).nullish(),
  websites: z.array(z.string().max(500)).max(100).default([]),
  currency: z.string().max(10).nullish(),
  from: day.nullish().catch(null),
  to: day.nullish().catch(null),
  angles: z
    .array(
      z.object({
        angle: z.string().max(500),
        rests_on: z.enum(angleKinds).catch('other'),
        only_for: z.string().max(300).nullish(),
        website: z.string().max(500).nullish(),
        ads: z.number().int().min(1).max(maxAds),
        spend: amount,
        purchases: z.number().int().min(0).max(10_000_000).nullish(),
        purchase_value: amount,
        roas: z.number().finite().min(0).max(10_000).nullish()
      })
    )
    .min(1)
    .max(12)
})

export type AdAngle = {
  words: string
  kind: AngleKind
  niche: string | null
  ads: number
  spend: number | null
  purchases: number | null
  purchase_value: number | null
  roas: number | null
}
export type AdsRead = {
  source: 'ads_manager' | 'ads_library'
  currency: string | null
  from: string | null
  to: string | null
  angles: AdAngle[]
  /** Left out: a medical claim, an offer, a holiday or not plain words. */
  leftOut: number
  /** Left out: its ads link to another website. */
  elsewhere: number
}

/** The JSON in the paste: alone, in a code block, or between other words. */
function jsonIn(text: string): unknown {
  const block = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)?.[1]
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  for (const candidate of [
    text,
    block,
    start >= 0 && end > start ? text.slice(start, end + 1) : undefined
  ]) {
    if (!candidate) continue
    try {
      return JSON.parse(candidate)
    } catch {
      // Not this one.
    }
  }
  return null
}

/**
 * A website's own name: `https://www.Shop.com/a?b` is `shop.com`. Letters
 * outside a-z become the name the web itself uses; anything else is ''.
 */
export function siteName(value: string) {
  const typed = value
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .split(/[/?#:\s]/)[0]!
  const url = URL.canParse(`https://${typed}`)
    ? new URL(`https://${typed}`)
    : null
  const host = (url?.hostname ?? '').replace(/^www\./, '').replace(/\.$/, '')
  return /^(?:[a-z0-9-]+\.)+[a-z0-9-]{2,}$/.test(host) ? host : ''
}

/** Addresses many stores share: never one brand's own. */
const shared =
  /^(?:(?:co|com|net|org|gov|edu|ac|ne|or|me|ltd|plc)\.[a-z]{2}|(?:uk|us|eu|gb|de|jp|sa|za|cn|ru|br|hu|no|se)\.com|(?:myshopify|shopify|wixsite|squarespace|bigcartel|bigcommerce|mybigcommerce|wordpress|etsy|facebook|instagram|tiktok|amazon)\.com|square\.site|webflow\.io|linktr\.ee|(?:vercel|netlify)\.app|pages\.dev)$/

/** The site is the brand's own, or a part of it (`try.shop.com`). */
function sameSite(site: string, brand: string) {
  const parent = brand.replace(/^(?:shop|store|m)\.(?=.+\..+)/, '')
  const own = shared.test(parent) ? brand : parent
  return (
    site === brand ||
    site === own ||
    (!shared.test(own) && site.endsWith(`.${own}`))
  )
}

/**
 * The pasted angles, each stored angle at most once: an angle the owner
 * edited is known by its old and its new words, and the numbers of one must
 * never replace the other's.
 */
export function oncePerStored(
  angles: readonly AdAngle[],
  stored: readonly { found_key: string; words: string }[]
) {
  const used = new Set<string>()
  return angles.filter(({ words }) => {
    const key = angleKey(words)
    const same =
      stored.find((s) => s.found_key === key) ??
      stored.find((s) => angleKey(s.words) === key)
    if (!same) return true
    if (used.has(same.found_key)) return false
    used.add(same.found_key)
    return true
  })
}

const nameKey = (v: string) => v.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

export type PasteResult =
  { ok: true; read: AdsRead } | { ok: false; error: string }
const refuse = (error: string): PasteResult => ({ ok: false, error })
const again = 'Ask Claude to send the GROS answer again, then paste all of it.'

export function readAdsPaste(
  text: string,
  brand: { code: string; name: string; domain: string }
): PasteResult {
  if (!text.trim()) return refuse('Paste Claude’s answer first.')
  if (text.length > maxPasteChars)
    return refuse(`This is longer than a GROS answer. ${again}`)
  const parsed = answer.safeParse(jsonIn(text))
  if (!parsed.success)
    return refuse(`This is not a complete GROS answer. ${again}`)
  const a = parsed.data

  // The right brand: the workspace's own code, then the website the ads
  // link to; the Page's name only when no website was read.
  if (a.code.trim().toLowerCase() !== brand.code.toLowerCase())
    return refuse(
      'This answer is for another brand. Press Learn from my ads here and paste that answer.'
    )
  const own = siteName(brand.domain)
  const listed = a.websites.filter((w) => w.trim())
  const sites = [...new Set(listed.map(siteName).filter(Boolean))]
  // One that is not an address counts too: it may be another store.
  const unclear = listed.some((w) => !siteName(w))
  if (sites.length) {
    if (!own || !sites.some((site) => sameSite(site, own)))
      return refuse(
        `These ads link to ${sites.slice(0, 2).join(' and ')}, not to ${own || 'your website'}. Nothing was saved.`
      )
  } else if (
    unclear ||
    !a.page ||
    !brand.name ||
    nameKey(a.page) !== nameKey(brand.name)
  )
    return refuse(
      'The answer does not show which website the ads link to, so GROS cannot tell they are yours. Nothing was saved.'
    )

  const library = a.source === 'ads_library'
  if (a.angles.reduce((sum, x) => sum + x.ads, 0) > maxAds)
    return refuse(`An ad was counted twice. ${again}`)
  const seen = new Set<string>()
  const angles: AdAngle[] = []
  let leftOut = 0
  let elsewhere = 0
  for (const x of a.angles) {
    // Two stores in one ad account: only what this one's ads say.
    const site = siteName(x.website ?? '')
    if (!site && (x.website?.trim() || sites.length > 1 || unclear))
      return refuse(
        `The answer does not say clearly which website each angle’s ads link to. ${again}`
      )
    if (site && !sameSite(site, own)) {
      elsewhere++
      continue
    }
    const words = plainLine(x.angle)
    if (angleProblem(words)) {
      leftOut++
      continue
    }
    if (seen.has(angleKey(words)))
      return refuse(`The angle “${words}” is listed twice. ${again}`)
    seen.add(angleKey(words))
    // The Ads Library shows no sales: a number there would be a guess.
    const spend = library ? null : (x.spend ?? null)
    const value = library ? null : (x.purchase_value ?? null)
    const stated = library ? null : (x.roas ?? null)
    const real = spend && value !== null ? value / spend : null
    if (
      (spend === 0 && (stated || value)) ||
      (real !== null &&
        stated !== null &&
        Math.abs(real - stated) > Math.max(0.1, real * 0.1))
    )
      return refuse(
        `The numbers for “${words}” do not add up: purchase value divided by spend is not its ROAS. ${again}`
      )
    const niche = x.only_for ? plainLine(x.only_for) : ''
    angles.push({
      words,
      kind:
        x.rests_on === 'other' ? (kindInWords(words) ?? 'other') : x.rests_on,
      niche: niche && !nicheProblem(niche) ? niche : null,
      ads: x.ads,
      spend,
      purchases: library ? null : (x.purchases ?? null),
      purchase_value: value,
      roas:
        real !== null
          ? Math.round(real * 100) / 100
          : spend === 0
            ? null
            : stated
    })
  }
  if (!angles.length)
    return refuse(
      elsewhere
        ? `No angle could be used: the ads link to other websites, not to ${own}. Nothing was saved.`
        : 'No angle could be used: each was an offer, a holiday or a medical claim. Nothing was saved.'
    )
  const currency = a.currency?.trim().toUpperCase() ?? ''
  const ordered = !a.from || !a.to || a.from <= a.to
  return {
    ok: true,
    read: {
      source: a.source,
      currency: /^[A-Z]{3}$/.test(currency) ? currency : null,
      from: ordered ? (a.from ?? null) : null,
      to: ordered ? (a.to ?? null) : null,
      angles,
      leftOut,
      elsewhere
    }
  }
}
