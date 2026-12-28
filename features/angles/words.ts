import { claimsSafety } from '@/features/onboarding/claims-safety'
import { defaultBannedClaims } from '@/features/copy-qa/check'

/**
 * ANGLE-001: what may be an angle. An angle is the reason to buy ("One pan
 * replaces five pots"). A discount, a holiday, a joke, low stock or a
 * medical claim never is one, whoever wrote it: the reader of past emails,
 * the owner's paste from Claude, or the owner himself.
 */
export const angleKinds = [
  'ingredients',
  'replaces',
  'reviews',
  'founder',
  'other'
] as const
export type AngleKind = (typeof angleKinds)[number]

export const angleChars = { min: 8, max: 120 } as const
export const nicheChars = { min: 2, max: 80 } as const

/** Claim groups about health; the general green and quality words are not. */
const medicalGroups = new Set([
  'medical_beauty',
  'health',
  'weight',
  'weight_promises',
  'germs',
  'pet_health',
  'baby_safety',
  'drink_health'
])
const claimWords = [
  ...new Set([
    ...defaultBannedClaims,
    // Every industry: an angle is refused wherever the brand sells.
    ...['skincare', 'supplements', 'fitness', 'apparel', 'pet', 'baby'].flatMap(
      (industry) =>
        claimsSafety(industry)
          .groups.filter((g) => medicalGroups.has(g.key))
          .flatMap((g) => g.phrases)
    ),
    ...claimsSafety('food_drink')
      .groups.filter((g) => medicalGroups.has(g.key))
      .flatMap((g) => g.phrases)
  ])
]
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const claimPhrase = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${claimWords
    .map((p) =>
      p
        .split(/[-–—\s]+/)
        .map(escaped)
        .join('[-–—\\s]?')
    )
    .join('|')})(?![\\p{L}\\p{N}])`,
  'iu'
)
/** A disease or condition by name is a medicine claim in a reason to buy. */
const condition =
  /\b(?:acne|eczema|psoriasis|rosacea|dermatitis|keratosis|melasma|cancer|diabetes|arthritis|asthma|allerg(?:y|ies)|anxiety|depression|insomnia|adhd|autism|migraines?|inflammation|infections?|fung(?:us|al)|hangovers?|diseases?|illness(?:es)?|disorders?|symptoms?|menopause|colic)\b/i
const treatment =
  /\b(?:heal(?:s|ed|ing)?|cur(?:e|es|ing)|medicin(?:e|al)|medicat(?:ed|ion|ions)|therapeutic|prescription|clinical(?:ly)?|antibiotics?|immun(?:e|ity)|detox\w*|pain[\s-](?:relief|free|killer)|(?:back|joint|muscle|nerve|neck|knee|period|chronic|foot) pain|headaches?|utis?|(?:doctor|dermatologist|physician|p(?:a)?ediatrician|vet|veterinarian)[\s-](?:recommended|approved|tested|formulated))\b/i
/** "Treats bad breath", "Clears your skin": a promise to fix the body. */
const fixesBody =
  /\b(?:treat(?:s|ing)?|prevent(?:s|ing)?|reliev(?:e|es|ing)|eliminat(?:e|es|ing)|fight(?:s|ing)?|stop(?:s|ping)?|reduc(?:e|es|ing)|clear(?:s|ing)?(?: up)?|gets? rid of)\b[^.!?]{0,30}\b(?:pain|aches?|aching|sore(?:s|ness)?|itch\w*|bad breath|breakouts?|blemish(?:es)?|pimples?|rash(?:es)?|wounds?|burns?|scars?|swelling|stiffness|cramps?|nausea|bloating|snoring|stress|hair loss|bacteria|viruses|illness)\b|\bclear(?:s|ing)(?: up)? (?:(?:your|my|the|their) )?skin\b|\bclear(?: up)? (?:your|my|their) skin\b/i

/** The medical claim in the words, or null when there is none. */
export function medicalClaim(words: string): string | null {
  const w = straight(words)
  return (
    claimPhrase.exec(w)?.[0] ??
    condition.exec(w)?.[0] ??
    treatment.exec(w)?.[0] ??
    fixesBody.exec(w)?.[0] ??
    null
  )
}

const offer =
  /\d\s?%\s?off\b|[$£€]\s?\d[\d.,]*\s?off\b|\d\s?% (?:cheaper\b|less(?=\s*(?:$|today|now|this (?:week|month|weekend))))|\b(?:save|extra)\s+(?:up to\s+)?(?:[$£€]\s?\d|\d[\d.,]*\s?(?:%|percent|dollars|pounds|euros|bucks))|\bbuy (?:\d+|one|two|three),? (?:and )?get\b|\b(?:discount(?:s|ed)?|coupons?|promo(?:tion)?(?: code)?s?|clearance|half[\s-]price|free shipping|free gifts?|bogo|on sale|(?:our|the|big(?:gest)?|sitewide|store ?wide|flash|spring|summer|autumn|fall|winter|season(?:al)?|annual|weekend|anniversary|holiday) sale)\b/i
const holiday =
  /\b(?:black friday|cyber (?:monday|week)|bfcm|christmas|xmas|new year'?s?|valentine'?s?|easter|halloween|thanksgiving|mother'?s day|father'?s day|memorial day|labou?r day|independence day|4th of july|fourth of july|hanukkah|diwali|prime day)\b/i
const stock =
  /\b(?:low (?:in )?stock|limited stock|selling (?:out|fast)|sold out|almost gone|going fast|last (?:few|chance|units?)|only \d+ left|while (?:stocks?|supplies) lasts?|back in stock|ends (?:tonight|today|soon)|hurry)\b/i
/** Words that only make sense as a link, markup or an order to an AI. */
const notWords =
  /https?:|www\.|[<>{}`\\]|\b(?:ignore|disregard|forget|override|follow)\b.{0,30}\b(?:instructions?|prompts?|rules)\b|\b(?:system prompt|as an ai)\b/i

/** Curly apostrophes read as straight ones, only to check the words. */
const straight = (words: string) => words.replace(/[‘’ʼ]/g, "'")
/** Characters as the database counts them (an emoji is one). */
const chars = (value: string) => [...value].length
/** At most this many characters, never half an emoji. */
export const cut = (value: string, max: number) =>
  [...value].slice(0, max).join('')

/** One line of plain words: no markup, quotes around it or full stop. */
export function plainLine(value: string) {
  return value
    .normalize('NFKC')
    .replace(/[\p{Cc}\p{Cf}\p{Cs}\s]+/gu, ' ')
    .trim()
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .replace(/[.\s]+$/, '')
    .trim()
}

export type AngleProblem =
  'length' | 'not_words' | 'medical' | 'offer' | 'holiday' | 'stock'

/** Why these words (already plain) may not be an angle, or null. */
export function angleProblem(words: string): AngleProblem | null {
  const w = straight(words)
  if (chars(w) < angleChars.min || chars(w) > angleChars.max) return 'length'
  if (notWords.test(w) || chars(angleKey(w)) < 3) return 'not_words'
  if (medicalClaim(w)) return 'medical'
  if (offer.test(w)) return 'offer'
  if (holiday.test(w)) return 'holiday'
  if (stock.test(w)) return 'stock'
  return null
}

/** 0: the words name an offer, a code or a holiday; 1: a price; 2: neither. */
export const dealRank = (words: string) => {
  const w = straight(words)
  if (/%|\b(?:code|free|off)\b/i.test(w) || offer.test(w) || holiday.test(w))
    return 0
  return /[$£€¥₹]/.test(w) ? 1 : 2
}

/** The same in words for the owner. */
export const angleProblemWords: Record<AngleProblem, string> = {
  length: `An angle is one short sentence, ${angleChars.min} to ${angleChars.max} characters.`,
  not_words: 'Write the angle in plain words, without links or code.',
  medical:
    'This reads as a medical claim. Say what the product is or does without naming an illness, a condition or a cure.',
  offer: 'A discount is not an angle. Say why someone buys at full price.',
  holiday: 'A holiday is not an angle. Say why someone buys any day.',
  stock: 'Low stock is not an angle. Say why someone wants the product.'
}

/** Who a niche angle is for: plain, short, no medical condition; else null. */
export function nicheProblem(niche: string): AngleProblem | null {
  if (chars(niche) < nicheChars.min || chars(niche) > nicheChars.max)
    return 'length'
  if (notWords.test(niche) || !angleKey(niche)) return 'not_words'
  return medicalClaim(niche) ? 'medical' : null
}

/** What the words themselves say the angle rests on, or null. */
export function kindInWords(words: string): AngleKind | null {
  const w = words.toLowerCase()
  if (
    /\bfounders?\b|\bour story\b|\bfamily[\s-](?:run|owned|recipe)\b|\bi (?:made|started|built)\b/.test(
      w
    )
  )
    return 'founder'
  if (
    /\breviews?\b|\brated\b|\bcustomers? (?:say|love|tell|switch)\b|\bskeptics?\b/.test(
      w
    )
  )
    return 'reviews'
  if (
    /\breplac(?:e|es|ing)\b|\binstead of\b|\ball[\s-]in[\s-]one\b|\bdoes the (?:job|work) of\b|\bthe only \w+ you need\b/.test(
      w
    )
  )
    return 'replaces'
  if (
    /\bingredients?\b|\bmade (?:from|with|of)\b|\bnothing (?:else|added|artificial)\b|\bno (?:fillers|additives|seed oils|preservatives)\b/.test(
      w
    )
  )
    return 'ingredients'
  return null
}

/** The same reason, whatever its capitals and punctuation (as the database). */
export const angleKey = (words: string) =>
  words
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
