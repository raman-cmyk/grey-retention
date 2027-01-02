'use client'

import { useState } from 'react'
import { campaignRemovalAction } from '@/features/campaign-workspace/removal-actions'
import { setupCall } from '@/features/campaign-workspace/setup-client'
import type { Letter } from '@/features/letter/letter'
import type { DraftView } from './view'

/** The setup behind a text email GROS may write again right here. */
const rewritable = (draft: DraftView | null, today: string) =>
  draft?.setup && draft.canDelete && draft.date && draft.date > today
    ? draft.setup
    : null

/**
 * The owner says what to change in a text email. He reads the new words
 * first; "Use the new words" makes that email and takes the old draft away.
 */
export function useLetter(draft: DraftView | null, today: string) {
  const [made, setMade] = useState<{ draft: string; letter: Letter } | null>(
    null
  )
  const setup = rewritable(draft, today)
  // New words belong to the draft they were written for.
  const letter = made && made.draft === draft?.id ? made.letter : null

  async function write(ask: string) {
    if (!draft || !setup) throw new Error('This email cannot change here.')
    const { letter: before, ...input } = setup
    const previous = letter ?? before
    const answer = await setupCall<{ letter: Letter }>({
      op: 'letter',
      request: crypto.randomUUID(),
      input,
      change: { ask, ...(previous ? { previous } : {}) }
    })
    setMade({ draft: draft.id, letter: answer.letter })
  }
  async function apply() {
    if (!draft || !setup || !letter) return ''
    const input = { ...setup, letter }
    const saved = await setupCall<{ setup: { id: string; revision: number } }>({
      op: 'save',
      request: crypto.randomUUID(),
      id: null,
      revision: 0,
      input
    })
    await setupCall({
      op: 'build',
      id: saved.setup.id,
      revision: saved.setup.revision,
      confirmed: true
    })
    const gone = await campaignRemovalAction({
      op: 'delete',
      id: draft.id,
      month: (draft.date ?? setup.date).slice(0, 7),
      confirmed: true
    })
    setMade(null)
    return 'error' in gone && gone.error
      ? 'I am making the changed email. The old draft is still here: skip it.'
      : 'I am making the changed email. I show it here when it is ready.'
  }
  return { letter, canWrite: !!setup, write, apply, drop: () => setMade(null) }
}
