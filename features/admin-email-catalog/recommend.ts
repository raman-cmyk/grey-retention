import { industryOf } from '@/features/competitors/intelligence/classifier'
import type { CatalogLabels } from './contracts'

/**
 * ADM-EMAIL-CATALOG-002: ranks profiled emails for a plain request such as
 * "skincare product drop teaser". Every word is matched against the field
 * it most likely means, so a skincare brand doing a product drop beats a
 * skincare welcome email and a camera product drop. Ties go to the better
 * reference (design quality), then the more certain profile.
 */

const stopWords = new Set(
  'a an and are as at be brand brands by email emails for from i in into is it its me my of on or our show some that the their them this to want we with need looking like'.split(
    ' '
  )
)

/** Shop talk to the profile's own words. */
const synonyms: Record<string, string[]> = {
  drop: ['product_drop', 'launch'],
  drops: ['product_drop', 'launch'],
  dropping: ['product_drop', 'teaser'],
  release: ['product_drop', 'launch'],
  launch: ['launch', 'product_drop'],
  launching: ['launch', 'product_drop'],
  new: ['new_arrivals', 'product_drop', 'launch'],
  teaser: ['teaser'],
  tease: ['teaser'],
  soon: ['teaser'],
  live: ['launch'],
  last: ['last_chance'],
  final: ['last_chance', 'final_touch'],
  ending: ['last_chance'],
  reminder: ['reminder'],
  bfcm: ['black_friday', 'cyber_monday'],
  blackfriday: ['black_friday'],
  cyber: ['cyber_monday'],
  christmas: ['holiday'],
  xmas: ['holiday'],
  valentine: ['valentines'],
  valentines: ['valentines'],
  mothers: ['mothers_day'],
  fathers: ['fathers_day'],
  cart: ['abandoned_cart', 'abandoned_checkout'],
  checkout: ['abandoned_checkout', 'abandoned_cart'],
  browse: ['browse_abandonment'],
  welcome: ['welcome'],
  onboarding: ['welcome'],
  winback: ['winback'],
  'win-back': ['winback'],
  restock: ['restock', 'back_in_stock'],
  back: ['back_in_stock', 'back_to_school'],
  bestseller: ['bestsellers'],
  bestsellers: ['bestsellers'],
  sale: ['sale'],
  discount: ['sale', 'discount_code'],
  gift: ['gift_guide', 'gifting', 'gift_with_purchase'],
  gifts: ['gift_guide', 'gifting'],
  quiz: ['quiz'],
  game: ['game', 'engagement'],
  bingo: ['game', 'engagement'],
  reviews: ['reviews', 'social_proof'],
  review: ['reviews', 'review_request'],
  ugc: ['ugc_gallery', 'ugc'],
  faq: ['faq'],
  bundle: ['bundle', 'bundle_builder'],
  education: ['education'],
  story: ['story', 'founder_story', 'story_narrative'],
  countdown: ['countdown'],
  plain: ['plain_text'],
  text: ['plain_text']
}

/** Words that name a stage of a campaign or flow. */
const stages: Record<string, string[]> = {
  teaser: ['teaser'],
  tease: ['teaser'],
  soon: ['teaser'],
  dropping: ['teaser'],
  live: ['launch'],
  now: ['launch'],
  reminder: ['reminder'],
  last: ['last_chance'],
  ending: ['last_chance'],
  final: ['last_chance', 'final_touch'],
  extended: ['extended'],
  first: ['first_touch'],
  follow: ['follow_up']
}

const word = (value: string) => value.toLowerCase().replaceAll('_', ' ')

export function queryWords(query: string) {
  return [
    ...new Set(
      query
        .toLowerCase()
        .replace(/[^a-z0-9#&'\- ]+/g, ' ')
        .split(/\s+/)
        .map((item) => item.replace(/^'+|'+$/g, ''))
        .filter(
          (item) =>
            /[a-z0-9]/.test(item) && item.length > 1 && !stopWords.has(item)
        )
    )
  ].slice(0, 12)
}

/** Postgres `to_tsquery` text that finds any of the words. */
export function anyWordQuery(words: string[]) {
  const terms = words
    .flatMap((item) => [item, ...(synonyms[item] ?? [])])
    .flatMap((item) => item.split(/[_\s-]+/))
    .map((item) => item.replace(/[^a-z0-9]/g, ''))
    .filter((item) => item.length > 1)
  return [...new Set(terms)].slice(0, 30).join(' | ')
}

const has = (text: string, term: string) =>
  new RegExp(`(^|[^a-z0-9])${term.replace(/[^a-z0-9 ]/g, '')}`).test(text)

export type Match = { score: number; reasons: string[] }

export function recommendScore(labels: CatalogLabels, query: string): Match {
  const words = queryWords(query)
  if (!words.length)
    return { score: labels.designQuality + labels.confidence, reasons: [] }
  const reasons = new Set<string>()
  let score = 0

  // The niche, most specific tag first.
  const niche = [...labels.nicheTags, labels.niche, ...labels.productTypes]
    .map(word)
    .join(' | ')
  // ADM-EMAIL-CATALOG-003: the saved niche is aligned per brand, so it wins.
  const specific = word(labels.niche || (labels.nicheTags.at(-1) ?? ''))
  const wantedIndustry = industryOf(query)
  if (wantedIndustry && wantedIndustry !== 'other') {
    if (wantedIndustry === labels.industry) {
      score += 3
      reasons.add('same industry')
    }
  }

  const intent: string[] = [
    labels.season,
    labels.offerType,
    labels.angle,
    ...labels.mechanics,
    labels.format
  ]
  const moment = word(`${labels.season} ${labels.occasion}`)
  const looks = [...labels.visualStyle, ...labels.tone, labels.heroType]
    .map(word)
    .join(' ')
  const text = [
    ...labels.keywords,
    ...labels.useWhen,
    labels.headline,
    labels.summary,
    labels.offer,
    labels.audience
  ]
    .map(word)
    .join(' | ')

  // Each part of the profile counts once, however many words hit it, so
  // "product drop" is one purpose match, not two.
  const hits = new Map<string, number>()
  const hit = (field: string, points: number, reason: string) => {
    hits.set(field, Math.max(hits.get(field) ?? 0, points))
    reasons.add(reason)
  }
  let loose = 0
  for (const term of words) {
    const meant = synonyms[term] ?? []
    if (has(specific, term)) hit('niche', 7, `niche: ${specific}`)
    else if (has(niche, term))
      hit('niche', 5, `niche: ${specific || labels.niche}`)
    if (meant.includes(labels.emailType) || has(word(labels.emailType), term))
      hit('type', 6, `type: ${word(labels.emailType)}`)
    if (
      stages[term]?.includes(labels.sequenceRole) ||
      has(word(labels.sequenceRole), term)
    )
      hit('stage', 3, `stage: ${word(labels.sequenceRole)}`)
    const used = meant.find((item) => intent.includes(item))
    if (used) hit(`uses:${used}`, 2, `uses: ${word(used)}`)
    if (has(moment, term) || meant.includes(labels.season))
      hit('moment', 3, `moment: ${labels.occasion || word(labels.season)}`)
    if (has(looks, term)) hit(`look:${term}`, 1, `look: ${term}`)
    if (has(text, term)) loose += 1
  }
  for (const points of hits.values()) score += points
  score += Math.min(loose, 5)
  const phrase = words.join(' ')
  if (words.length > 1 && text.includes(phrase)) score += 4

  // Better references first among equal matches.
  score += (labels.designQuality - 3) * 1.2 + labels.confidence * 1.5
  return {
    score: Math.round(score * 10) / 10,
    reasons: [...reasons].slice(0, 4)
  }
}

export function rankCatalog<T extends { labels: CatalogLabels | null }>(
  rows: T[],
  query: string
) {
  return rows
    .map((row) => ({
      row,
      match: row.labels
        ? recommendScore(row.labels, query)
        : { score: -100, reasons: [] }
    }))
    .sort((left, right) => right.match.score - left.match.score)
}
