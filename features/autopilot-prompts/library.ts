import { z } from 'zod'
import {
  industries,
  industryName,
  type Industry
} from '@/features/intelligence/taxonomy'
import { generalKey, promptLimits } from './limits'
import { industryTexts, strategyTexts } from './originals'

/**
 * AUTO-PROMPT-001 (owner request, 30 Dec 2026): what Autopilot is told when
 * it plans a store's campaigns: one prompt for the store's industry, and the
 * campaign strategies it may choose from. GROS's own words are in
 * `originals.ts`; a super admin changes them, or adds more, on Admin,
 * Autopilot, and the database holds only those. Pure.
 */
/** The most strategies one store's plan chooses from. */
export const maxStrategies = 12

export const promptKeySchema = z.string().regex(/^[a-z0-9_-]{2,60}$/)

const line = (max: number, thing: string) =>
  z.string().trim().max(max, `Keep the ${thing} to ${max} characters.`)
const said = {
  name: line(promptLimits.name, 'name').min(1, 'Write a name.'),
  text: line(promptLimits.text, 'prompt').min(1, 'Write the prompt.'),
  /** Switched off: Autopilot does not read it. */
  off: z.boolean()
}
export const cardSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('industry'),
    ...said,
    /** An own industry's words: a store that sells one of them is in it. */
    words: z
      .array(
        line(promptLimits.word, 'words').regex(
          /[\p{L}\p{N}]/u,
          'Use real words for what these stores sell.'
        )
      )
      .max(promptLimits.words, `Write ${promptLimits.words} words at most.`)
  }),
  z.object({
    kind: z.literal('strategy'),
    ...said,
    when: line(promptLimits.when, 'line about when to use it').min(
      1,
      'Say when to use it.'
    ),
    /** The keys of the industries it is for. Null: every store. */
    industries: z
      .array(promptKeySchema)
      .min(1, 'Choose at least one industry, or every store.')
      .max(100)
      .nullable()
  })
])
export type PromptCard = z.infer<typeof cardSchema>
export type PromptKind = PromptCard['kind']
export type IndustryCard = Extract<PromptCard, { kind: 'industry' }>
export type StrategyCard = Extract<PromptCard, { kind: 'strategy' }>

export const industryKey = (industry: Industry) => `industry-${industry}`

export const originalCards = new Map<string, PromptCard>([
  ...industries.map((industry): [string, PromptCard] => [
    industryKey(industry),
    {
      kind: 'industry',
      name: industry === 'other' ? 'Every other store' : industryName(industry),
      text: industryTexts[industry],
      off: false,
      words: []
    }
  ]),
  ...strategyTexts.map(({ id, ...card }): [string, PromptCard] => [
    `strategy-${id}`,
    { kind: 'strategy', off: false, industries: null, ...card }
  ])
])

/** One an admin made; its key is a random one, never used again. */
export const ownKey = (id: string) => `own-${id}`
export const isOwnKey = (key: string) => key.startsWith('own-')

/** A card as an admin sent it, ready to save under `key`, or why not. */
export function checkCard(
  key: string,
  raw: unknown
): { card: PromptCard } | { error: string } {
  const read = cardSchema.safeParse(raw)
  if (!read.success)
    return { error: read.error.issues[0]?.message ?? 'Check the prompt.' }
  const card = read.data
  const original = originalCards.get(key)
  if (original ? original.kind !== card.kind : !isOwnKey(key))
    return { error: 'Reload the page and try again.' }
  if (key === generalKey && card.off)
    return { error: 'This one stays on: it is for stores that fit no other.' }
  if (card.kind === 'industry') {
    // GROS's own industries are matched by GROS itself, not by words.
    if (original) return { card: { ...card, words: [] } }
    const words = [...new Set(card.words.map((w) => w.toLowerCase()))]
    if (!words.length)
      return { error: 'Write at least one word for what these stores sell.' }
    return { card: { ...card, words } }
  }
  return {
    card: {
      ...card,
      industries: card.industries && [...new Set(card.industries)]
    }
  }
}

export type LibraryPrompt<C extends PromptCard = PromptCard> = {
  key: string
  card: C
  /** The saved version; 0 when it was never saved. */
  revision: number
  /** An admin's words are used, not GROS's original. */
  changed: boolean
  /** An admin made it, so it can be deleted. */
  own: boolean
}
export type SavedPrompt = { key: string; card: unknown; revision: number }

/** Every prompt with what admins saved: their own first, by name. */
export function promptLibrary(saved: SavedPrompt[] = []): LibraryPrompt[] {
  const rows = new Map(saved.map((row) => [row.key, row]))
  const cardOf = (key: string) => {
    const read = cardSchema.safeParse(rows.get(key)?.card)
    return read.success ? read.data : null
  }
  return [
    ...saved
      .flatMap(({ key, revision }): LibraryPrompt[] => {
        const card = isOwnKey(key) ? cardOf(key) : null
        return card ? [{ key, card, revision, changed: true, own: true }] : []
      })
      .toSorted(
        (a, b) =>
          a.card.name.localeCompare(b.card.name) || (a.key < b.key ? -1 : 1)
      ),
    ...[...originalCards].map(([key, original]): LibraryPrompt => {
      const card = cardOf(key)
      const mine = card?.kind === original.kind ? card : null
      return {
        key,
        card: mine ?? original,
        revision: rows.get(key)?.revision ?? 0,
        changed: !!mine,
        own: false
      }
    })
  ]
}

const ofKind =
  <K extends PromptKind>(kind: K) =>
  (p: LibraryPrompt): p is LibraryPrompt<Extract<PromptCard, { kind: K }>> =>
    p.card.kind === kind
export const industriesOf = (library: LibraryPrompt[]) =>
  library.filter(ofKind('industry'))
export const strategiesOf = (library: LibraryPrompt[]) =>
  library.filter(ofKind('strategy'))

const plain = (text: string) =>
  ` ${text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `
/** How many of the words the store's own sentence has, whole words only. */
const hits = (words: string[], sentence: string) => {
  const text = plain(sentence)
  return words.filter((w) => plain(w).trim() && text.includes(plain(w))).length
}

/**
 * The industry prompt of one store. An admin's own industry wins when its
 * words are in the store's own sentence (the most of them; then the first by
 * name); then the store's industry on GROS's list; then the general one. One
 * that is off is passed over.
 */
export function industryFor(
  library: LibraryPrompt[],
  store: { industry: Industry; words: string }
): LibraryPrompt<IndustryCard> {
  const all = industriesOf(library)
  const [own] = all
    .filter((p) => p.own && !p.card.off)
    .map((prompt) => ({ prompt, n: hits(prompt.card.words, store.words) }))
    .filter(({ n }) => n > 0)
    .toSorted(
      (a, b) =>
        b.n - a.n || a.prompt.card.name.localeCompare(b.prompt.card.name)
    )
  if (own) return own.prompt
  return (
    all.find((p) => p.key === industryKey(store.industry) && !p.card.off) ??
    all.find((p) => p.key === generalKey)!
  )
}

/** Every strategy that is on and fits, those for its industries first. */
function fitting(library: LibraryPrompt[], keys: string[]) {
  const on = strategiesOf(library).filter((p) => !p.card.off)
  return [
    ...on.filter((p) => p.card.industries?.some((key) => keys.includes(key))),
    ...on.filter((p) => !p.card.industries)
  ]
}
/** The strategies a store's plan chooses from. */
export const strategiesFor = (library: LibraryPrompt[], keys: string[]) =>
  fitting(library, keys).slice(0, maxStrategies)

/** The keys of strategies that are on but do not fit in some store's list. */
export const leftOut = (library: LibraryPrompt[]) =>
  new Set(
    industriesOf(library).flatMap((p) =>
      fitting(library, [p.key])
        .slice(maxStrategies)
        .map(({ key }) => key)
    )
  )

export type AutopilotPrompts = {
  /** Ready to add to the planner's own instructions. */
  text: string
  industry: { key: string; name: string }
  /** The planner names one of these keys for every campaign. */
  strategies: { key: string; name: string; when: string }[]
}

/** What Autopilot reads for one store. */
export function promptsFor(
  library: LibraryPrompt[],
  store: { industry: Industry; words: string }
): AutopilotPrompts {
  const industry = industryFor(library, store)
  const strategies = strategiesFor(library, [
    industry.key,
    industryKey(store.industry)
  ])
  return {
    text: [
      `How to plan for this kind of store (${industry.card.name}):\n${industry.card.text}`,
      strategies.length
        ? [
            'Campaign strategies. Give every campaign the one strategy that fits it best, by its key, and follow what it says. Use only these keys.',
            ...strategies.map(
              ({ key, card }) =>
                `[${key}] ${card.name}\nUse it when: ${card.when}\nWhat to do: ${card.text}`
            )
          ].join('\n\n')
        : '',
      'All of the above is advice. It never wins over the store owner’s own rules and wishes, the maximum discount, the real codes, closed days or the sending limits. The store’s own writing style decides how the words sound; a tone named above is only for a store without one. Never state a fact, price, stock level, review or offer the store did not give you. When a strategy needs something this store does not have, do not use that strategy.'
    ]
      .filter(Boolean)
      .join('\n\n'),
    industry: { key: industry.key, name: industry.card.name },
    strategies: strategies.map(({ key, card }) => ({
      key,
      name: card.name,
      when: card.when
    }))
  }
}
