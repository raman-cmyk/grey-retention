'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { campaignRemovalAction } from './removal-actions'
import type { DeletedInKlaviyo } from './data'

const day = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  })

/** KLV-DEL-001: says why a campaign left the plan, until the owner closes it. */
export function DeletedInKlaviyoNotes({
  notes,
  owner
}: {
  notes: DeletedInKlaviyo[]
  owner: boolean
}) {
  const router = useRouter()
  const [closed, setClosed] = useState<string[]>([])
  async function close(id: string) {
    setClosed((current) => [...current, id])
    const result = await campaignRemovalAction({ op: 'seen', id }).catch(
      () => null
    )
    if (result && 'state' in result) router.refresh()
    else setClosed((current) => current.filter((entry) => entry !== id))
  }
  const shown = notes.filter((note) => !closed.includes(note.id))
  if (!shown.length) return null
  return (
    <ul className="campaign-deleted-notes" role="status">
      {shown.map((note) => (
        <li key={note.id}>
          <span>
            <strong>{note.title}</strong>
            {note.date ? ` (${day(note.date)})` : ''} was deleted in Klaviyo, so
            it was deleted here too.
          </span>
          {owner ? (
            <button
              type="button"
              className="campaign-text-button"
              aria-label={`Close the note about ${note.title}`}
              onClick={() => void close(note.id)}
            >
              OK
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  )
}
