import { z } from 'zod'

/** BRAND-RULES-001: the shared shapes of the owner's do's and don'ts. */
export const maxRuleLength = 300

/** A rule GROS offers in a chat, under its answer. */
export const ruleOfferSchema = z.object({
  id: z.uuid(),
  kind: z.enum(['do', 'dont']),
  rule: z.string().min(5).max(maxRuleLength),
  words: z.array(z.string().max(80)).max(10),
  said: z.string().max(300)
})
export type RuleOffer = z.infer<typeof ruleOfferSchema>
/** What the owner answered: `kept` a rule, or `no`, only this time. */
export type RuleAnswer = 'kept' | 'no'

export type OwnerRule = {
  id: string
  kind: 'do' | 'dont'
  rule: string
  words: string[]
  revision: number
}

/** Two ways to write one rule have one key. */
export const ruleKey = (rule: string) =>
  rule
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}%]+/gu, ' ')
    .trim()

/**
 * Words the copy checks can refuse, each once. A bare number is left out:
 * "20%" would also refuse "20% cotton".
 */
export function cleanWords(words: readonly string[]) {
  const out = new Map<string, string>()
  for (const raw of words) {
    const word = raw
      .normalize('NFKC')
      .replace(/[‘’]/g, "'")
      .replace(/\s+/g, ' ')
      .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}%]+$/gu, '')
    if (word.length >= 2 && word.length <= 80 && /\p{L}/u.test(word))
      out.set(word.toLowerCase(), word)
  }
  return [...out.values()].slice(0, 10)
}

/** Whether a text holds a blocked word, as a whole word. */
export function hasWord(text: string, word: string) {
  const plain = (v: string) =>
    v.normalize('NFKC').replace(/[‘’]/g, "'").replace(/\s+/g, ' ')
  const escaped = plain(word).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(
    `(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`,
    'iu'
  ).test(plain(text))
}

/** The words in quotes of a don't he typed: Never say “cheap”. */
export function quotedWords(kind: 'do' | 'dont', rule: string) {
  if (kind === 'do') return []
  return cleanWords(
    [...rule.matchAll(/[“"„]([^“”"„]{2,80})[”"“]/g)].map((m) => m[1]!)
  )
}

/** The rules as data for a model that is not reached through `runAgent`. */
export const rulesAsData = (rules: readonly OwnerRule[]) =>
  rules.length
    ? {
        note: 'Hard rules the store owner set for every email of this brand. Follow each one in the words, the design, the pictures and the offer. They win over the reference, the design pack, the playbook and your own taste.',
        do: rules.filter((r) => r.kind === 'do').map((r) => r.rule),
        never: rules.filter((r) => r.kind === 'dont').map((r) => r.rule),
        ...(rules.some((r) => r.words.length)
          ? { never_use_these_words: rules.flatMap((r) => r.words) }
          : {})
      }
    : undefined
