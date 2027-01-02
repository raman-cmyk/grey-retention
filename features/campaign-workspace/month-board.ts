import type { CampaignCard, CampaignPlan } from './contracts'
import type { SetupInput, SetupRow } from './setup-contract'
import {
  bestSellers,
  defaultAudience,
  mostSetupProducts,
  type SetupProduct
} from './setup-defaults'

/** CAMP-MONTH-001: the plan of a month as a list the owner can change. */
export type Planned = CampaignPlan['campaigns'][number]
export type PlanOptions = {
  products: SetupProduct[]
  audiences: { id: string; label: string }[]
  offers: { code: string; percent: number }[]
}

const same = (a: string, b: string) =>
  a.trim().toLowerCase().replace(/\s+/g, ' ') ===
  b.trim().toLowerCase().replace(/\s+/g, ' ')

export const byDay = (campaigns: readonly Planned[]) =>
  [...campaigns].sort((a, b) => a.date.localeCompare(b.date))

/**
 * A saved message holds 8,000 characters. Nothing is dropped from a long
 * plan: its explanations get shorter until it fits.
 */
export function shorterPlan(
  campaigns: Planned[],
  fits: () => boolean,
  assign: (campaigns: Planned[]) => void
) {
  const steps: ((c: Planned) => Planned)[] = [
    (c) => ({ ...c, goal: c.goal.slice(0, 80) }),
    (c) => ({ ...c, design_words: c.design_words?.slice(0, 2) }),
    (c) => ({ ...c, products: c.products?.slice(0, 1) }),
    (c) => ({ ...c, goal: c.goal.slice(0, 40), design_words: undefined }),
    // A full five-per-week month still keeps every title, day and reference.
    (c) => ({ ...c, goal: c.goal.slice(0, 20) })
  ]
  let now = campaigns
  for (const step of steps) {
    now = now.map(step)
    assign(now)
    if (fits()) break
  }
  return now
}

/** What the plan's names are in this store. A name it does not know: null. */
export function planChoices(c: Planned, options: PlanOptions) {
  const productIds = (c.products ?? [])
    .flatMap(
      (name) =>
        options.products.find((p) => p.id === name || same(p.title, name))
          ?.id ?? []
    )
    .filter((id, i, all) => all.indexOf(id) === i)
    .slice(0, mostSetupProducts)
  const offer = c.offer
    ? (options.offers.find((o) => same(o.code, c.offer!))?.code ?? null)
    : null
  const audience = c.audience
    ? options.audiences.find(
        (a) => a.id === c.audience || same(a.label, c.audience!)
      )?.id
    : undefined
  return {
    productIds,
    offer,
    // A segment he does not have is never swapped for another one.
    audience: audience ?? (c.audience ? '' : defaultAudience(options.audiences))
  }
}

/** What stops this email from being made, in the owner's words. */
export function planMissing(c: Planned, options: PlanOptions, today: string) {
  if (c.date <= today) return 'Choose a later day'
  if (c.channel === 'sms') return null
  const choice = planChoices(c, options)
  if (!choice.audience)
    return c.audience
      ? `${c.audience} is not one of your segments`
      : 'Choose who gets it'
  if (c.offer && !choice.offer) return `${c.offer} is not one of your codes`
  const unknown = (c.products ?? []).find(
    (name) =>
      !planChoices({ ...c, products: [name] }, options).productIds.length
  )
  if (unknown) return `${unknown} is not in your store`
  if (choice.productIds.length) return null
  if (c.kind === 'sales') return 'Choose a product'
  return c.channel === 'email_design' && !c.reference
    ? 'Choose a design or a product'
    : null
}

/** The same setup the owner would fill in himself for this one email. */
export function planSetup(c: Planned, options: PlanOptions): SetupInput {
  const choice = planChoices(c, options)
  const noProduct = c.channel !== 'sms' && !choice.productIds.length
  return {
    mode: 'single',
    title: c.title,
    brief: c.goal.padEnd(2, '.'),
    date: c.date,
    time: '10:00',
    channel: c.channel,
    playbook: null,
    intensity: 'balanced',
    productIds: choice.productIds,
    audience: choice.audience,
    offerCode: choice.offer,
    ...(noProduct ? { messageOnly: true as const } : {}),
    reference: c.channel === 'email_design' ? c.reference : null,
    references: {},
    skipped: []
  }
}

type Made = Pick<SetupRow, 'state' | 'input'>
/** The setup that already made this email: it is never made twice. */
export const madeFrom = <T extends Made>(c: Planned, setups: readonly T[]) =>
  setups.find(
    (s) =>
      s.state === 'submitted' &&
      same(s.input.title, c.title) &&
      s.input.date === c.date
  )

/** The same for an email someone else of the team made: its card is there. */
export const madeCard = (c: Planned, cards: readonly CampaignCard[]) =>
  cards.find(
    (card) =>
      card.move?.kind !== 'plan' &&
      card.date === c.date &&
      !!card.setupTitle &&
      same(card.setupTitle, c.title)
  )

/** The days he moved ideas of this plan to on the calendar. */
export function movedPlan(
  campaigns: readonly Planned[],
  cards: readonly CampaignCard[],
  chat: string | undefined
) {
  if (!chat) return [...campaigns]
  return campaigns.map((c) => {
    const card = cards.find(
      (card) =>
        card.move?.kind === 'plan' &&
        card.chat === chat &&
        card.title === c.title &&
        card.planned === c.date
    )
    return card?.date && card.date !== c.date ? { ...c, date: card.date } : c
  })
}

/** What GROS must know that the messages do not say. */
export function planContext(campaigns: readonly Planned[]) {
  return [
    'The plan now:',
    ...campaigns.map((c, i) =>
      [
        `${i + 1}. ${c.date}`,
        c.title,
        c.channel,
        c.kind,
        c.products?.join(', '),
        c.offer,
        c.audience,
        c.reference
      ]
        .filter(Boolean)
        .join(' | ')
    )
  ].join('\n')
}

/** Words that find designs, also for a plan from before `design_words`. */
export const planDesignWords = (c: Planned) =>
  (c.design_words?.length
    ? c.design_words
    : c.kind === 'education'
      ? ['how to', 'guide', 'tips']
      : c.kind === 'story'
        ? ['story', 'meet', 'behind']
        : [c.offer ? 'sale' : 'new', 'best seller']
  ).join(', ')

/** A new line in the list: about the best seller, on the next free day. */
export function newPlanned(
  campaigns: readonly Planned[],
  days: { from: string; to: string },
  options: PlanOptions | null
): Planned {
  let date = days.from
  while (campaigns.some((c) => c.date === date) && date < days.to)
    date = new Date(Date.parse(date + 'T12:00:00Z') + 86400000)
      .toISOString()
      .slice(0, 10)
  const best = options ? bestSellers(options.products)[0]?.title : undefined
  return {
    date,
    title: 'New email',
    channel: 'email_design',
    goal: 'What should this email say?',
    reference: null,
    kind: 'sales',
    products: best ? [best] : []
  }
}
