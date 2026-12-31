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
import type { IdeaInput, IdeaOption, IdeasOutput } from './ideas-agent'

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

const readable = (html: string | null) =>
  (html ?? '')
    .replace(/<(style|head|title)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\{[{%][\s\S]*?[%}]\}/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()

export type OptionTest = { flow: string; change: FlowChangeB | null }
/** The options the AI may choose from, and what each one stands for. */
export function optionsFor(
  choices: readonly Choice[],
  tests: readonly AbTest[]
) {
  const options: IdeaOption[] = []
  const meant = new Map<string, OptionTest>()
  const add = (o: Omit<IdeaOption, 'option'>, test: OptionTest) => {
    const option = String(options.length + 1)
    options.push({ option, ...o })
    meant.set(option, test)
  }
  for (const { flow, offers, first } of choices) {
    const about = {
      flow: flow.name,
      emails: flow.emails.filter((m) => m.channel !== 'text').length
    }
    for (const change of offers.slice(0, 2))
      add(
        {
          kind: 'offer',
          ...about,
          now: offerWords(change.from),
          other: offerWords(change.to)
        },
        { flow: flow.id, change }
      )
    if (first)
      add(
        {
          kind: 'subject',
          ...about,
          now: first.subject,
          other: null,
          preview: first.preview,
          about: readable(
            flow.emails.find((m) => m.channel !== 'text')?.html ?? null
          ).slice(0, 600)
        },
        { flow: flow.id, change: null }
      )
  }
  const input: IdeaInput = {
    options,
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

export const storedIdea = z.object({
  flow: z.uuid(),
  why: z.string().max(200),
  kind: z.enum(['offer', 'subject']),
  change: z.unknown()
})
export type StoredIdea = z.infer<typeof storedIdea>
export type Idea = {
  flow: string
  flowName: string
  why: string
  change: FlowChangeB
  sides: [string, string]
}

/** Only what code knows to be true is kept of the AI's answer. */
export function ideasFrom(
  output: IdeasOutput,
  meant: ReadonlyMap<string, OptionTest>,
  choices: readonly Choice[]
): StoredIdea[] {
  const used = new Set<string>()
  return output.ideas.flatMap((idea): StoredIdea[] => {
    const option = meant.get(idea.option)
    const choice = choices.find((c) => c.flow.id === option?.flow)
    if (!option || !choice || used.has(option.flow)) return []
    let change = option.change
    if (!change) {
      const known = `${choice.first?.subject} ${choice.first?.preview} ${readable(
        choice.flow.emails.find((m) => m.channel !== 'text')?.html ?? null
      )}`
      const said = `${idea.subject ?? ''} ${idea.preview ?? ''}`
      // A number the email does not hold would be made up.
      const numbers = (words: string) => words.match(/\d+(?:[.,]\d+)*/g) ?? []
      const held = new Set(numbers(known))
      if (numbers(said).some((n) => !held.has(n))) return []
      change = changeOf('subject', {
        subject: idea.subject ?? '',
        preview: idea.preview ?? '',
        was: choice.first?.subject ?? ''
      })
      if (!change || 'problem' in versionB(choice.flow.emails, change))
        return []
    }
    used.add(option.flow)
    const { kind, ...rest } = change
    return [{ flow: option.flow, why: idea.why, kind, change: rest }]
  })
}

/** The kept ideas that can still be started, as the page shows them. */
export function openIdeas(
  stored: readonly StoredIdea[],
  choices: readonly Choice[]
): Idea[] {
  return stored.flatMap((idea) => {
    const choice = choices.find((c) => c.flow.id === idea.flow)
    const change = changeOf(idea.kind, idea.change)
    if (!choice || !change) return []
    if (change.kind === 'offer') {
      const still = choice.offers.some(
        (o) => o.from.code === change.from.code && o.to.code === change.to.code
      )
      if (!still) return []
    } else if (!choice.first || choice.first.subject === change.subject)
      return []
    return [
      {
        flow: idea.flow,
        flowName: choice.flow.name,
        why: idea.why,
        change,
        sides:
          change.kind === 'offer'
            ? [offerWords(change.from), offerWords(change.to)]
            : [choice.first!.subject, change.subject]
      }
    ]
  })
}
