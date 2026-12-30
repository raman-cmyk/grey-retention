import { toneForWriters } from '@/features/brand-tone/tone'
import { parse, type DefaultTreeAdapterTypes as T } from 'parse5'
import {
  checkCopy,
  factRules,
  type DiscountCode
} from '@/features/copy-qa/check'
import { rulesAsData } from '@/features/brand-rules/words'
import { referenceBrief } from '@/features/campaign-workspace/setup-defaults'
import { previewRepeat } from '@/features/email-build/preview-pair'
import type { Store } from '@/features/email-build/ports'
import type { CampaignCopy, DesignIssue } from './contracts'
import { isNonProduct } from '@/features/onboarding/catalog/non-product'

export const campaignSubjectKey = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

const productTopics = [
  /\b(?:lips?|lipsticks?|lipgloss|lipbalms?)\b/i,
  /\bserums?\b/i,
  /\bdeodorants?\b/i,
  /\bsunscreens?\b|\bSPF\b/i,
  /\b(?:cleansers?|cleansing|soaps?)\b/i,
  /\b(?:shampoo|haircare|conditioner)\b/i
]

export function pickReferenceProduct<T extends { title: string }>(
  catalog: readonly T[],
  subject: string
): T[] {
  // GROS chooses here, so never an add-on (ONB-202).
  const products = catalog.filter((product) => !isNonProduct(product))
  const topics = productTopics.filter((topic) => topic.test(subject))
  if (topics.length === 1) {
    const match = products.find((product) => topics[0]!.test(product.title))
    if (match) return [match]
  }
  return products.slice(0, 1)
}

export function brandWritingContext(store: Store) {
  return {
    owner_rules: rulesAsData(store.ownerRules ?? []),
    // COPY-STYLE-001: how the owner chose his emails to sound; it wins.
    writing_style: store.writingStyle,
    voice: store.founderVoice,
    owner_tone: store.tone && toneForWriters(store.tone),
    customer_phrasing: store.customerWords?.slice(0, 10),
    liked_examples: store.ownerExamples?.likes.slice(0, 6),
    disliked_examples: store.ownerExamples?.never.slice(0, 6),
    avoided_phrases: store.neverWords,
    recent_subjects: store.pastSubjects
      ?.slice(0, 8)
      .map(({ subject }) => subject)
  }
}

/** Older setup forms inserted the reference subject as part of their default brief. */
export function originalCampaignBrief(value?: string) {
  if (!value || value.startsWith('Adapt this reference layout for our brand:'))
    return referenceBrief
  return value
}

export function campaignOffer(
  selected: DiscountCode | null,
  eligible: DiscountCode[],
  code?: string
) {
  if (selected) return selected
  if (!code) return null
  return (
    eligible.find((offer) => offer.code.toLowerCase() === code.toLowerCase()) ??
    null
  )
}

const filler =
  /\b(?:elevate your (?:daily )?routine|a little luxury|meet your new obsession|your new go[- ]to|give your skin the love it deserves|good for you and good for the planet|unlock the power of|a game changer|the ultimate must-have)\b/gi

const comparable = (text: string) =>
  text
    .normalize('NFKC')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()

/**
 * GROS-ASK-005: in an email about no product a discount of his own words
 * passes within his max; any other discount still needs the code.
 */
export const ownDiscountRules = (input: {
  offer: { percent: number } | null
  ownerMessage?: string
  maxDiscountPercent?: number
}) =>
  input.ownerMessage === undefined
    ? { maxDiscountPercent: input.offer?.percent ?? 0 }
    : {
        ownerMessage: input.ownerMessage,
        maxDiscountPercent: Math.max(
          input.offer?.percent ?? 0,
          input.maxDiscountPercent ?? 0
        )
      }

export function checkCampaignCopy(
  copy: CampaignCopy,
  input: {
    store: Store
    products: Store['products']
    offer: DiscountCode | null
    sendAt: string
    referenceSubject: string
    omitPrices: boolean
    /** A flow email: facts need no approval (FLOW-OFFER-001). */
    factsOpen?: boolean
    /** GROS-ASK-005: his own words, for an email about no product. */
    ownerMessage?: string
    /** The most he allows, for a discount he words himself. */
    maxDiscountPercent?: number
  }
): DesignIssue[] {
  const { store, products, offer, sendAt, referenceSubject, omitPrices } = input
  const issues: DesignIssue[] = []
  const add = (message: string) => issues.push({ check: 'copy', message })
  if (!products.some((product) => product.id === copy.lead_product_id))
    add('Choose a lead product from this campaign’s catalog selection.')
  if (
    copy.offer_code &&
    copy.offer_code.toLowerCase() !== offer?.code.toLowerCase()
  )
    add(
      'Choose an active offer from the job or write the campaign without a code.'
    )
  const subject = campaignSubjectKey(copy.subject)
  if (
    (referenceSubject && subject === campaignSubjectKey(referenceSubject)) ||
    store.ownerExamples?.never.some(
      (example) =>
        example.subject && campaignSubjectKey(example.subject) === subject
    )
  )
    add('Write an original subject that suits the brand and this campaign.')
  const repeat = previewRepeat(
    copy.subject,
    copy.preview_text,
    store.brand.name
  )
  if (repeat) add(repeat)
  const ids = copy.blocks.map((block) => block.id)
  if (
    new Set(ids).size !== ids.length ||
    !ids.includes('hero') ||
    !ids.includes('primary_cta')
  )
    add('Give every copy block a unique ID and include hero and primary_cta.')
  const words = [
    copy.subject,
    copy.preview_text,
    ...copy.blocks.map((block) => block.text)
  ]
  const headline = [
    copy.subject,
    copy.preview_text,
    copy.blocks.find(({ id }) => id === 'hero')?.text ?? ''
  ]
  const priceCaps = headline.flatMap((line) => [
    ...line.matchAll(
      /\b(?:under|below|less than)\s*([$€£])\s*(\d+(?:\.\d+)?)/gi
    )
  ])
  if (
    input.ownerMessage === undefined &&
    priceCaps.some(([, symbol, cap]) =>
      products.some(({ price }) => {
        const amount = price.match(/([$€£])\s*(\d[\d,]*(?:\.\d+)?)/)
        return (
          !amount ||
          amount[1] !== symbol ||
          Number(amount[2]!.replaceAll(',', '')) >= Number(cap)
        )
      })
    )
  )
    add(
      'Choose an original angle. The featured catalog includes products that do not fit the headline’s price ceiling.'
    )
  const cliches = [
    ...new Set(
      words.flatMap((text) =>
        [...text.matchAll(filler)].map(([phrase]) => phrase.toLowerCase())
      )
    )
  ]
  if (cliches.length)
    add(
      `Replace generic phrases with a concrete product or use moment: ${cliches.join(', ')}.`
    )
  if (omitPrices && words.some((line) => /(?:[$€£]\s*\d)/.test(line)))
    add('Keep this price-free. Remove prices from every line of copy.')
  for (const failure of checkCopy({
    draft: {
      subject: copy.subject,
      preview: copy.preview_text,
      blocks: copy.blocks
    },
    facts: store.facts,
    codes: offer ? [offer] : [],
    ...ownDiscountRules(input),
    productNames: products.map((product) => product.title),
    sendAt
  }).failures)
    if (!(input.factsOpen && factRules.has(failure.rule))) add(failure.reason)
  return [...new Map(issues.map((issue) => [issue.message, issue])).values()]
}

function copyBlocksInHtml(html: string) {
  const blocks = new Map<string, string[]>()
  const stack = [...parse(html).childNodes]
  while (stack.length) {
    const node = stack.pop()!
    if (
      !('tagName' in node) ||
      ['head', 'script', 'style', 'noscript'].includes(node.tagName)
    )
      continue
    const marker = node.attrs.find(
      (attribute) => attribute.name === 'data-gros-copy'
    )?.value
    if (marker) {
      const text: string[] = []
      const inside: T.ChildNode[] = [...node.childNodes].reverse()
      while (inside.length) {
        const child = inside.pop()!
        if (child.nodeName === '#text' && 'value' in child)
          text.push(child.value)
        if (
          'tagName' in child &&
          !['script', 'style', 'noscript'].includes(child.tagName)
        ) {
          if (child.tagName === 'br') text.push(' ')
          else inside.push(...[...child.childNodes].reverse())
        }
      }
      blocks.set(marker, [
        ...(blocks.get(marker) ?? []),
        comparable(text.join(''))
      ])
    }
    stack.push(...node.childNodes)
  }
  return blocks
}

export function verifyCampaignCopy(
  copy: CampaignCopy,
  candidate: { subject: string; preview_text: string; html: string },
  exactMarkers = false
): DesignIssue[] {
  if (
    comparable(copy.subject) !== comparable(candidate.subject) ||
    comparable(copy.preview_text) !== comparable(candidate.preview_text)
  )
    return [
      {
        check: 'copy',
        message:
          'Use the subject and preview from review_copy. Review the copy again when either changes.'
      }
    ]
  const mapped = copyBlocksInHtml(candidate.html)
  if (exactMarkers && mapped.size !== copy.blocks.length)
    return [
      {
        check: 'copy',
        message: 'The marked copy blocks differ from the saved review.'
      }
    ]
  const changed = copy.blocks.find(
    ({ id, text }) =>
      mapped.get(id)?.length !== 1 || mapped.get(id)?.[0] !== comparable(text)
  )
  return changed
    ? [
        {
          check: 'copy',
          message: `The reviewed ${changed.id} text is missing or changed. Put it in one element with the matching data-gros-copy ID, or review the revised copy first.`
        }
      ]
    : []
}
