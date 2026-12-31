'use client'

import { Fragment, useState, type ReactNode } from 'react'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { undoBrandChange } from './actions'
import type { Undoable } from './undoable'

const idOf = (change: Undoable | null | undefined) => Number(change?.id ?? 0)
const short = (words: string) =>
  words.length > 34 ? `${words.slice(0, 33).trimEnd()}…` : words

/**
 * Undo of his latest change to one part. Its answer stays after the button
 * has gone with the change, until he changes the part again.
 */
export function UndoButton({
  change,
  of,
  named = false
}: {
  change: Undoable | null | undefined
  /** What goes back, for screen readers: "Colors". */
  of: string
  /** Says it on the button too, where it is not clear from its place. */
  named?: boolean
}) {
  const [newest, setNewest] = useState(idOf(change))
  if (idOf(change) > newest) setNewest(idOf(change))
  return (
    <div className="flex flex-col items-end">
      <ActionAnswers key={newest}>
        {change ? (
          <ActionButton
            key={change.id}
            action={undoBrandChange}
            label={named ? `Undo “${short(of)}”` : 'Undo'}
            spokenLabel={named ? undefined : `Undo: ${of}`}
            kind="quiet"
            size="row"
            fields={{ change: change.id }}
          />
        ) : null}
      </ActionAnswers>
    </div>
  )
}

/** How often his latest change went away: undone, here or in another tab. */
export function useUndone(change: Undoable | null | undefined) {
  const id = idOf(change)
  const [seen, setSeen] = useState({ id, times: 0 })
  if (id === seen.id) return seen.times
  const times = id < seen.id ? seen.times + 1 : seen.times
  setSeen({ id, times })
  return times
}

/** An editor that forgets what it said ("Colors saved.") after an Undo. */
export function FreshAfterUndo({
  change,
  children
}: {
  change: Undoable | null | undefined
  children: ReactNode
}) {
  return <Fragment key={useUndone(change)}>{children}</Fragment>
}
