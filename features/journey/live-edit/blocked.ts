import { hasWord, type OwnerRule } from '@/features/brand-rules/words'
import type { LiveChange } from './draft'

/** The new words a change brings into the flow. */
const newWords = ({ what }: LiveChange): string[] =>
  what.kind === 'email'
    ? what.edits.flatMap((e) => (e.do === 'words' ? e.to : []))
    : what.kind === 'subject' || what.kind === 'preview' || what.kind === 'body'
      ? [what.to]
      : []

/**
 * BRAND-RULES-001: a change that brings in a word the owner blocked is left
 * out, and said.
 */
export function withoutBlocked(
  { made, problems }: { made: LiveChange[]; problems: string[] },
  rules: readonly OwnerRule[]
) {
  const blocked = rules.flatMap((r) => r.words)
  const found = new Set<string>()
  const kept = made.filter((change) => {
    const text = newWords(change)
    const hit = blocked.filter((w) => text.some((t) => hasWord(t, w)))
    hit.forEach((w) => found.add(w))
    return !hit.length
  })
  return {
    made: kept,
    problems: [
      ...problems,
      ...[...found].map(
        (w) => `“${w}” is in your don’ts, so I left that change out.`
      )
    ]
  }
}
