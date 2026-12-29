import type { ApprovedAngle } from '@/features/angles/pick'
import {
  ownNumbers,
  type BrandFacts,
  type DiscountCode
} from '@/features/copy-qa/check'
import { moneyIn } from '@/features/email-build/inspect'
import type { Store } from '@/features/email-build/ports'
import { angleOf } from '@/features/inbox/facts'
import {
  discoverOffers,
  type DiscoveredOffer
} from '@/features/offers/discovery'
import type { CampaignCopy, DesignIssue } from './contracts'
import type { EditorialPlan } from './editorial-contract'

type Objective = EditorialPlan['objective']
export type OfferDirection =
  | { kind: 'percent'; code: string; percent: number; reason: string }
  | { kind: 'shipping'; policy: 'always' | { over: number }; reason: string }
  | { kind: 'none' | 'needs_review'; reason: string }

export type CampaignDirection = {
  /** `journey_flow` (FLOW-102): fixed by the flow's recipe, never by evidence. */
  source: 'planned_campaign' | 'selected_reference' | 'journey_flow'
  objective: Objective
  goal: string
  angle: string
  /** ANGLE-002: the owner's approved angle this email uses, with its proof. */
  approved_angle?: ApprovedAngle
  lead_product_id: string
  /** GROS-ASK-005: the email is about no product. The lead only fills its field. */
  no_product?: true
  /** FLOW-109: the products a brand email of a flow may show, kept for the job. */
  product_ids?: string[]
  offer: OfferDirection
}

type ReferenceDirection = {
  subject: string
  angle: string | null
  emailType: string | null
  offerKind: string | null
  offerPercent: number | null
}

const referenceAngles: Record<string, string> = {
  restock:
    'Bring back a familiar favorite only if its restock is confirmed. Otherwise lead with a reason to revisit it.',
  seasonal:
    'Put the product in a timely seasonal use case for this audience and send date.',
  launch:
    'Show what is new and why it matters. Use launch language only for confirmed new products or launches.',
  sale: 'Make the verified value clear early and show why this product is worth choosing.',
  bestseller:
    'Show why customers choose this product, using this brand’s sales evidence or verified reviews.',
  bestsellers:
    'Show why customers choose this product, using this brand’s sales evidence or verified reviews.',
  social_proof:
    'Lead with verified customer proof that resolves a real question about the product.',
  story:
    'Use a true story from this brand to explain why the product exists and why the reader should care.',
  education:
    'Teach one useful tip or routine using this product and approved benefits.',
  bundle:
    'Show how the products work together without inventing a bundle or bundle price.',
  gifting:
    'Help the reader choose a gift for a specific recipient or occasion from the selected products.',
  value:
    'Explain the product’s value for a concrete use case. Use only the offer and prices verified by GROS.',
  product_benefit:
    'Lead with one verified benefit and show it in a specific customer use case.',
  problem_solution:
    'Name a problem this audience recognizes, then demonstrate one supported way the product helps.',
  lifestyle:
    'Lead with a recognizable moment in the reader’s day where this product fits.',
  scarcity:
    'Give a concrete reason to act. Claim scarcity only when the brand confirms it.',
  urgency:
    'Explain the verified reason to act now. Use a deadline only when GROS confirms one.',
  exclusivity:
    'Show what makes the product distinct. Promise access or exclusivity only when confirmed.',
  community:
    'Connect the product to a real practice or value this brand shares with customers.',
  sustainability:
    'Show one specific, verified materials or sourcing choice and what it means to the reader.'
}

const goals: Record<Objective, string> = {
  first_purchase:
    'Give a new shopper a concrete reason to buy for the first time.',
  repeat_purchase:
    'Give an existing customer a reason to reorder or try a complementary product.',
  product_discovery:
    'Show why the lead product is worth exploring and make the next step clear.',
  launch:
    'Introduce the confirmed launch and explain why it matters to this audience.',
  retention:
    'Reconnect with existing customers through a relevant reason to return.',
  education: 'Teach something useful and show where the product fits.'
}

const noOfferRequested =
  /\b(?:no|without|skip|remove|omit|don't (?:use|include|add)|do not (?:use|include|add))\s+(?:(?:an?|the|any)\s+)?(?:offers?|discounts?|promo(?:tion)?s?|sales?\s+offer)\b|\b(?:keep (?:it|this) (?:at )?|use )?(?:full|regular)[ -]price\s+(?:only|campaign|email)\b/i
const offerRequested =
  /\b(?:include|use|add|run|lead with)\s+(?:(?:an?|the|our|a real)\s+)?(?:offers?|discounts?|promo(?:tion)?|sale)\b/i

export type DirectionEvidence = {
  ref: ReferenceDirection
  planned: boolean
  ownerGoal: string | null
  ownerBrief: string | null
  audience: string | null
  noOffer: boolean
  selectedOffer: boolean
  /** GROS-ASK-005: his own words, for an email about no product. */
  ownerMessage?: string
  selected: DiscountCode | null
  eligible: DiscountCode[]
  shipping: BrandFacts['freeShipping']
  products: Store['products']
  rankedProducts?: { product_id: string }[]
  measuredAngles?: { angle: string; repeated: boolean }[]
  brandAngles?: string[]
  measuredOffers?: { code: string; percent: number; rpr: number }[]
  /**
   * ANGLE-002: the approved angle picked for this email. It beats the
   * reference's. `words` are the owner's own when they hold it.
   */
  approved?: { approved: ApprovedAngle; words: string } | null
}

/** What the owner himself asked this email to say, or null. */
export function ownersAngle(goal: string | null, brief: string | null) {
  const said = [goal, brief]
    .find(Boolean)
    ?.replace(noOfferRequested, '')
    .replace(offerRequested, '')
    .replace(/^[\s.,!:-]+|[\s.,!:-]+$/g, '')
  return said && !/^(?:please|thanks|thank you)$/i.test(said) ? said : null
}

/** The product the email leads with: known before its angle. */
export function leadProduct(
  input: Pick<DirectionEvidence, 'planned' | 'products' | 'rankedProducts'>
) {
  const available = new Map(
    input.products.map((product) => [product.id, product])
  )
  const bestseller = input.rankedProducts?.find(({ product_id }) =>
    available.has(product_id)
  )
  return input.planned
    ? input.products[0]!
    : ((bestseller && available.get(bestseller.product_id)) ??
        input.products[0]!)
}

function offerDirection(
  input: DirectionEvidence,
  owner: string
): OfferDirection {
  if (input.noOffer || noOfferRequested.test(owner))
    return {
      kind: 'none',
      reason: 'The owner asked for a campaign without an offer.'
    }
  if (input.selectedOffer)
    return input.selected
      ? {
          kind: 'percent',
          code: input.selected.code,
          percent: input.selected.percent,
          reason: 'The owner selected this approved offer.'
        }
      : {
          kind: 'needs_review',
          reason:
            'The selected offer is no longer eligible for this send. Choose an approved offer or choose No offer in GROS.'
        }
  if (input.planned)
    return {
      kind: 'none',
      reason:
        input.ownerMessage === undefined
          ? 'The campaign plan has no offer for this send.'
          : 'There is no discount code. State a discount, a gift or free shipping only when the owner’s brief does, in exactly those terms.'
    }
  const kind =
    input.ref.offerKind ?? (offerRequested.test(owner) ? 'percent' : null)
  if (kind === 'shipping' && input.shipping && input.shipping !== 'never')
    return {
      kind: 'shipping',
      policy: input.shipping,
      reason:
        'Use this brand’s verified free-shipping terms for the reference’s shipping angle.'
    }
  if (
    kind === 'percent' ||
    kind === 'amount' ||
    kind === 'sale' ||
    kind === 'code'
  ) {
    const target = input.ref.offerPercent
    const scores = new Map(
      (input.measuredOffers ?? []).map(({ code, percent, rpr }) => [
        `${code.toLowerCase()}:${percent}`,
        rpr
      ])
    )
    const score = (offer: DiscountCode) =>
      scores.get(`${offer.code.toLowerCase()}:${offer.percent}`) ?? -1
    const selected = [...input.eligible].sort(
      (a, b) =>
        score(b) - score(a) ||
        (target
          ? Math.abs(a.percent - target) - Math.abs(b.percent - target)
          : 0) ||
        a.percent - b.percent ||
        a.code.localeCompare(b.code)
    )[0]
    if (selected)
      return {
        kind: 'percent',
        code: selected.code,
        percent: selected.percent,
        reason:
          score(selected) >= 0
            ? 'The reference calls for a discount. This active brand offer has the strongest matching measured send history.'
            : 'The reference calls for a discount. Use this active brand offer and its approved terms.'
      }
  }
  return kind
    ? {
        kind: 'needs_review',
        reason:
          'The reference leads with an offer that GROS cannot verify for this send. Save the draft for review, then choose an approved offer or choose No offer in GROS.'
      }
    : {
        kind: 'none',
        reason:
          'This reference gives readers a reason to shop without a promotional offer.'
      }
}

function referenceAngle(ref: ReferenceDirection) {
  if (ref.angle === 'founder_story') return 'story'
  if (ref.angle && referenceAngles[ref.angle]) return ref.angle
  if (
    ref.emailType === 'gift_guide' ||
    /\b(?:gifting|gift (?:guide|ideas|picks)|gifts? (?:for|under))\b/i.test(
      ref.subject
    )
  )
    return 'gifting'
  const inferred = angleOf(ref.subject)
  return inferred !== 'other' ? inferred : ref.emailType
}

function campaignObjective(
  owner: string,
  audience: string,
  angle: string | null
): Objective {
  if (
    /\b(?:first (?:order|purchase)|new subscribers?|never (?:ordered|purchased))\b/i.test(
      owner
    )
  )
    return 'first_purchase'
  if (
    /\b(?:re-?order|replenish(?:ment)?|repeat purchase|restock reminder)\b/i.test(
      owner
    )
  )
    return 'repeat_purchase'
  if (/\b(?:win[ -]?back|lapsed|retain|retention|re-?engage)\b/i.test(owner))
    return 'retention'
  if (/\b(?:launch|introduc(?:e|ing)|new arrival)\b/i.test(owner))
    return 'launch'
  if (
    /\b(?:teach|educat\w*|how to|tips)\b/i.test(owner) ||
    angle === 'education'
  )
    return 'education'
  if (
    /\b(?:never (?:ordered|purchased)|non[ -]?buyers?|new subscribers?)\b/i.test(
      audience
    )
  )
    return 'first_purchase'
  if (
    /\b(?:repeat buyers?|past (?:buyers?|customers?)|existing customers?)\b/i.test(
      audience
    )
  )
    return 'repeat_purchase'
  return 'product_discovery'
}

export function chooseCampaignDirection(
  input: DirectionEvidence
): CampaignDirection {
  const owner = [input.ownerGoal, input.ownerBrief].filter(Boolean).join('\n')
  const approved = input.approved?.approved
  const style = input.planned || approved ? null : referenceAngle(input.ref)
  const objective = campaignObjective(owner, input.audience ?? '', style)
  const offer = offerDirection(input, owner)
  const lead = leadProduct(input)
  const measured = input.measuredAngles?.find(({ repeated }) => repeated)?.angle
  const supportingAngle = measured ?? input.brandAngles?.[0]
  const referenceIdea = style && referenceAngles[style]
  const chosenAngle = ownersAngle(input.ownerGoal, input.ownerBrief)
  return {
    source: input.planned ? 'planned_campaign' : 'selected_reference',
    objective,
    goal: input.planned
      ? input.ownerGoal || input.ownerBrief || goals[objective]
      : goals[objective],
    angle:
      input.approved?.words ||
      chosenAngle ||
      (referenceIdea && `${referenceIdea} Build it around ${lead.title}.`) ||
      supportingAngle?.slice(0, 300) ||
      `Show where ${lead.title} fits in the reader’s day and lead with one verified reason to choose it.`,
    ...(approved ? { approved_angle: approved } : {}),
    lead_product_id: lead.id,
    ...(input.ownerMessage === undefined ? {} : { no_product: true as const }),
    offer
  }
}

export function currentDirectionOffer(
  direction: CampaignDirection,
  eligible: DiscountCode[]
) {
  const offer = direction.offer
  return offer.kind === 'percent'
    ? (eligible.find(
        ({ code, percent }) => code === offer.code && percent === offer.percent
      ) ?? null)
    : null
}

export function campaignDirectionIssues(
  direction: CampaignDirection,
  copy: CampaignCopy,
  objective: Objective | undefined,
  offer: DiscountCode | null,
  shipping: BrandFacts['freeShipping'],
  /** The owner asked for changes: the offer may stay out or move. */
  offerOptional = false,
  /** GROS-ASK-005: what he offers in his own words is no other promotion. */
  ownerMessage?: string
): DesignIssue[] {
  const issues: DesignIssue[] = []
  // His brief as short lines: the reader of offers skips a long one.
  const his = discoverOffers(
    (ownerMessage ?? '').replace(/([.!?])\s+/g, '$1\n')
  )
  const own = ownNumbers(ownerMessage)
  const saidByHim = ({ kind, label, value }: DiscoveredOffer) =>
    kind === 'percent'
      ? own.discounts.has(Number(value.percent))
      : kind === 'amount'
        ? moneyIn(label).some((amount) => own.moneyOff.has(amount))
        : his.some((offer) => offer.kind === kind) ||
          (kind === 'sale' && own.discounts.size + own.moneyOff.size > 0)
  const add = (message: string) => issues.push({ check: 'brief', message })
  if (objective && objective !== direction.objective)
    add(
      `Use the GROS campaign objective: ${direction.objective.replaceAll('_', ' ')}.`
    )
  if (copy.lead_product_id !== direction.lead_product_id)
    add('Use the lead product selected by GROS for this campaign.')
  const headline = [
    copy.subject,
    copy.preview_text,
    copy.blocks.find(({ id }) => id === 'hero')?.text
  ]
    .filter(Boolean)
    .join('\n')
  const featured = discoverOffers(headline)
  const everything = [headline, ...copy.blocks.map(({ text }) => text)].join(
    '\n'
  )
  // A flow keeps sending: next to the store's code it promises nothing else.
  if (
    direction.source === 'journey_flow' &&
    offer &&
    copy.offer_code &&
    discoverOffers(everything).some(
      ({ kind, value }) =>
        !['shipping', 'code', 'signup', 'percent'].includes(kind) ||
        (kind === 'percent' && value.percent !== offer.percent)
    )
  )
    add(
      `Offer only the store’s ${offer.code} code: no gift, bundle or other discount.`
    )
  if (direction.offer.kind === 'percent') {
    if (!offer)
      add(
        'The GROS offer is no longer eligible. Save the draft for review and choose a current offer in GROS.'
      )
    else if (offerOptional) {
      if (
        copy.offer_code
          ? copy.offer_code.toLowerCase() !== offer.code.toLowerCase()
          : discoverOffers(everything).some(({ kind }) => kind !== 'shipping')
      )
        add(
          `Use only the store’s ${offer.code} code, and submit it in offer_code.`
        )
    } else if (
      copy.offer_code?.toLowerCase() !== offer.code.toLowerCase() ||
      !featured.some(({ value }) => value.percent === offer.percent)
    )
      add(
        `Lead with GROS’s approved ${offer.percent}% offer and submit its code in offer_code.`
      )
  } else if (direction.offer.kind === 'shipping') {
    if (JSON.stringify(shipping) !== JSON.stringify(direction.offer.policy))
      add(
        'The verified shipping terms changed. Save the draft for review and check the offer in GROS.'
      )
    else if (
      copy.offer_code ||
      !featured.some(({ kind }) => kind === 'shipping')
    )
      add(
        'Lead with the verified free-shipping offer from GROS and leave offer_code empty.'
      )
  } else if (
    copy.offer_code ||
    discoverOffers(everything).some(
      (found) =>
        found.kind !== 'code' &&
        !saidByHim(found) &&
        // A flow email answers doubts: shipping terms are a fact there, and
        // facts need no approval in a flow (FLOW-OFFER-001).
        !(direction.source === 'journey_flow' && found.kind === 'shipping')
    )
  ) {
    add('Keep this campaign free of promotional offers as directed by GROS.')
  }
  return issues
}
