import { z } from 'zod'
import type { DiscountCode } from '@/features/offers/source'
import {
  changeOf,
  codesIn,
  offerWords,
  versionB,
  type FlowChangeB,
  type Letter
} from './change'
import type { AbTest } from './contract'
import { maxIdeas, type IdeaInput, type IdeasOutput } from './ideas-agent'
import {
  levers,
  newGift,
  newPromise,
  type Place,
  type PlaceOption
} from './places'

/** ABT-001: what can be tested now, and the ideas made from it. Pure. */
export type TestableFlow = {
  id: string
  name: string
  emails: Letter[]
}
export type Choice = {
  flow: TestableFlow
  /** Offer tests GROS can make for it, biggest difference first. */
  offers: Extract<FlowChangeB, { kind: 'offer' }>[]
  /** Why there is none, in the owner's words. */
  noOffer: string | null
  /** The first email's subject and preview now. */
  first: { subject: string; preview: string } | null
}

export function choiceOf(
  flow: TestableFlow,
  codes: readonly DiscountCode[] | null
): Choice {
  const first = flow.emails.find((m) => m.channel !== 'text')
  const carried = codesIn(flow.emails, codes ?? [])
  const from = carried.length === 1 ? carried[0]! : null
  let noOffer: string | null = !codes
    ? 'GROS could not read your discount codes. Try again.'
    : carried.length > 1
      ? 'This flow has more than one code, so GROS cannot test one against another.'
      : from
        ? 'Add a second code with another percent and no end date under Brand, Offers.'
        : 'This flow has no discount code to test.'
  const offers: Choice['offers'] = []
  for (const to of codes ?? []) {
    if (!from) break
    const change = changeOf('offer', {
      from: { code: from.code, percent: from.percent },
      to: { code: to.code, percent: to.percent }
    })
    if (change?.kind !== 'offer') continue
    const made = versionB(flow.emails, change)
    if ('problem' in made) noOffer = made.problem
    else offers.push(change)
  }
  const gap = (c: (typeof offers)[number]) =>
    Math.abs(c.to.percent - c.from.percent)
  offers.sort((a, b) => gap(b) - gap(a))
  return {
    flow,
    offers,
    noOffer: offers.length ? null : noOffer,
    first: first?.subject
      ? { subject: first.subject.trim(), preview: first.preview?.trim() ?? '' }
      : null
  }
}

/** What each option the AI may choose stands for. */
export function optionsFor(
  all: readonly PlaceOption[],
  tests: readonly AbTest[]
) {
  const meant = new Map(all.map((o, i) => [String(i + 1), o]))
  const input: IdeaInput = {
    places: [...new Set(all.map((o) => o.place))].map((place) => ({
      kind: place.source,
      name: place.name,
      numbers: place.facts,
      messages: place.detail ?? [],
      ...(place.words ? { first_email: place.words } : {}),
      options: [...meant].flatMap(([option, o]) =>
        o.place === place
          ? [
              {
                option,
                test: o.lever,
                a: o.a,
                b: o.b,
                judged_by: o.goal,
                ...(o.weeks ? { weeks_at_least: o.weeks } : {})
              }
            ]
          : []
      )
    })),
    learned: tests
      .filter((t) => t.status === 'answer')
      .slice(0, 10)
      .map((t) => ({
        where: t.place,
        tested: `${t.name}: ${t.sides[0].label} or ${t.sides[1].label}`,
        result: t.words
      }))
  }
  return { input, meant }
}

/** `v` 2: the ideas from before had one small test and no numbers. */
export const storedIdea = z.object({
  v: z.literal(2),
  source: z.enum(['draft', 'flow', 'popup', 'email']),
  id: z.string().max(64),
  place: z.string().max(200),
  lever: z.enum(levers),
  goal: z.enum(['orders', 'clicks', 'signups']),
  a: z.string().max(400),
  b: z.string().max(400),
  why: z.string().max(300),
  facts: z.array(z.string().max(300)).max(4),
  weeks: z.int().nullable(),
  sample: z.boolean(),
  /** The code version B gives. */
  code: z.string().max(40).nullable(),
  /** The popup's other offer. */
  offer: z.string().max(64).nullable()
})
export type Idea = z.infer<typeof storedIdea>

const numbers = (words: string) =>
  (words.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/,/g, ''))

/** Only what code knows to be true is kept of the AI's answer. */
export function ideasFrom(
  output: IdeasOutput,
  meant: ReadonlyMap<string, PlaceOption>
): Idea[] {
  const used = new Set<Place>()
  return output.ideas
    .flatMap((idea): Idea[] => {
      const option = meant.get(idea.option)
      // Two tests in one place cannot be told apart.
      if (!option || used.has(option.place)) return []
      const { place } = option
      const b = option.b ?? idea.opening?.trim()
      if (!b) return []
      const known = [
        ...place.facts,
        ...(place.detail ?? []),
        place.words ?? '',
        option.a,
        option.b ?? '',
        String(option.weeks ?? '')
      ].join(' ')
      // A number that is not in the store's own would be made up.
      const held = new Set(numbers(known))
      const said = option.b === null ? `${idea.why} ${b}` : idea.why
      if (numbers(said).some((n) => !held.has(n))) return []
      if (newGift(idea.why, known)) return []
      if (
        option.b === null &&
        (/[{}<>]/.test(b) || newPromise(b, `${option.a} ${place.words ?? ''}`))
      )
        return []
      used.add(place)
      return [
        {
          v: 2,
          source: place.source,
          id: place.id,
          place: place.name,
          lever: option.lever,
          goal: option.goal,
          a: option.a,
          b,
          why: idea.why,
          facts: place.facts,
          weeks: option.weeks,
          sample: !!place.sample,
          code: option.code ?? null,
          offer: option.offer ?? null
        }
      ]
    })
    .slice(0, maxIdeas)
}

/** What is true now, to check the kept ideas against. */
export type Now = {
  choices: readonly Choice[]
  /** The codes a flow may carry; null: not readable. */
  codes: readonly DiscountCode[] | null
  /** What can be tested in the popups now. */
  popups: readonly PlaceOption[]
}

/** The kept ideas that can still be started. */
export const openIdeas = (kept: readonly Idea[], now: Now): Idea[] =>
  kept.filter((idea) => {
    if (idea.source === 'popup')
      return now.popups.some(
        (o) => o.place.id === idea.id && o.offer === idea.offer
      )
    if (idea.source === 'draft')
      return now.choices.some(
        (c) =>
          c.flow.id === idea.id &&
          c.offers.some(
            (o) => o.to.code === idea.code && offerWords(o.to) === idea.b
          )
      )
    // A code that ended, or is above the max discount now.
    return (
      idea.code === null ||
      !!now.codes?.some(
        (c) => c.code === idea.code && idea.b.startsWith(offerWords(c))
      )
    )
  })

/** A place that could not be read now keeps the ideas it had. */
export const withUnread = (
  found: readonly Idea[],
  kept: readonly Idea[],
  unread: readonly Idea['source'][]
): Idea[] =>
  [...found, ...kept.filter((k) => unread.includes(k.source))]
    .filter(
      (idea, i, all) =>
        all.findIndex((x) => x.source === idea.source && x.id === idea.id) === i
    )
    .slice(0, maxIdeas)
