'use client'

import { useState } from 'react'
import { usePressed } from '@/components/ui/use-pressed'
import { Button } from '@/components/gros/button'
import { LetterPaper } from '@/features/campaign-workspace/letter-paper'
import { campaignRemovalAction } from '@/features/campaign-workspace/removal-actions'
import { setupCall } from '@/features/campaign-workspace/setup-client'
import type { Letter } from '@/features/letter/letter'
import type { DraftView } from './view'

/**
 * The owner tells GROS what to change in a text email. He reads the new words
 * first; "Use this one" makes that email and takes the old draft away.
 */
export function FixText({
  draft,
  ask,
  setAsk,
  onRewritten,
  onDone
}: {
  draft: DraftView & { setup: NonNullable<DraftView['setup']> }
  ask: string
  setAsk: (ask: string) => void
  /** While he has new words to choose, the old ones cannot be final. */
  onRewritten: (yes: boolean) => void
  onDone: (note: string) => void
}) {
  const [letter, setLetter] = useState<Letter | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const working = usePressed(busy)
  const before = draft.setup.letter

  async function run(step: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await step()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'This did not work. Try again.')
    } finally {
      setBusy(false)
    }
  }
  const { letter: _before, ...input } = draft.setup
  void _before
  const write = () =>
    run(async () => {
      const previous = letter ?? before
      const made = await setupCall<{ letter: Letter }>({
        op: 'letter',
        request: crypto.randomUUID(),
        input,
        change: { ask: ask.trim(), ...(previous ? { previous } : {}) }
      })
      setLetter(made.letter)
      onRewritten(true)
      setAsk('')
    })
  const use = () =>
    run(async () => {
      const saved = await setupCall<{
        setup: { id: string; revision: number }
      }>({
        op: 'save',
        request: crypto.randomUUID(),
        id: null,
        revision: 0,
        input: { ...input, letter }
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
        month: (draft.date ?? input.date).slice(0, 7),
        confirmed: true
      })
      onDone(
        'error' in gone && gone.error
          ? 'The changed email is being made. The old draft is still here: leave it to me.'
          : 'The changed email is being made. I show it here when it is ready.'
      )
    })
  return (
    <div className="autopilot-fix">
      {letter ? <LetterPaper letter={letter} busy={busy} /> : null}
      <form
        className="autopilot-say"
        onSubmit={(e) => {
          e.preventDefault()
          if (ask.trim().length > 1) void write()
        }}
      >
        <input
          aria-label="Tell GROS what to change"
          placeholder="Tell GROS what to change"
          maxLength={300}
          value={ask}
          disabled={busy}
          onChange={(e) => setAsk(e.target.value)}
        />
        <Button
          type="submit"
          size="row"
          kind={letter ? 'outline' : 'main'}
          label="Change it"
          disabled={busy || ask.trim().length < 2}
          aria-busy={busy && working('use')['aria-busy'] === false}
        />
        {letter ? (
          <Button
            size="row"
            kind="quiet"
            label="Keep the old words"
            disabled={busy}
            onClick={() => {
              setLetter(null)
              onRewritten(false)
            }}
          />
        ) : null}
        {letter ? (
          <Button
            size="row"
            label="Use this one"
            disabled={busy}
            {...working('use')}
            onClick={() => void use()}
          />
        ) : null}
      </form>
      {error ? <p role="alert">{error}</p> : null}
    </div>
  )
}
