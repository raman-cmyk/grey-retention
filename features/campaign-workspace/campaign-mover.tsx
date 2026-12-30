'use client'

import { useCallback, useEffect, useState } from 'react'
import { CalendarArrowUp } from 'lucide-react'
import type { CampaignCard } from './contracts'
import { campaignMoveStatus, moveCampaignAction } from './move-actions'
import { whenLabel } from './when-label'

type Ask = { card: CampaignCard; date: string }
type Note = { text: string; problem?: boolean; undo?: Ask }
const pollMs = 2500
const dragType = 'application/x-gros-campaign'

/**
 * CAMP-MOVE-001: choose a campaign and give it another day: drag it, or
 * click its move button and then the day. A draft moves at once and can be
 * put back; a scheduled one asks first, because it changes in Klaviyo too.
 */
export function useCampaignMover({
  cards,
  today,
  refresh
}: {
  cards: CampaignCard[]
  today: string
  refresh: () => void
}) {
  const [chosen, setChosen] = useState<CampaignCard | null>(null)
  const [dragging, setDragging] = useState(false)
  const [over, setOver] = useState<string | null>(null)
  const [ask, setAsk] = useState<Ask | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<Note | null>(null)
  /** Shown on its new day before the saved calendar is read again. */
  const [placed, setPlaced] = useState<{ id: string; date: string } | null>(
    null
  )
  // The saved calendar has it now: from here on that one counts.
  if (placed && cards.find((c) => c.id === placed.id)?.date === placed.date)
    setPlaced(null)
  const [started, setStarted] = useState<string | null>(null)
  // Also a move begun before this page was opened.
  const following = started ?? cards.find((c) => c.moving)?.id ?? null

  useEffect(() => {
    if (!following) return
    let live = true
    let timer: ReturnType<typeof setTimeout>
    async function look() {
      const result = await campaignMoveStatus(following).catch(() => null)
      if (!live) return
      if (!result || ('state' in result && result.state === 'moving')) {
        timer = setTimeout(look, pollMs)
        return
      }
      setStarted(null)
      setPlaced(null)
      setNote(
        'error' in result
          ? { text: result.error, problem: true }
          : { text: 'Moved. Klaviyo confirmed the new day.' }
      )
      refresh()
    }
    timer = setTimeout(look, pollMs)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [following, refresh])

  const cancel = useCallback(() => {
    setChosen(null)
    setDragging(false)
    setOver(null)
  }, [])
  useEffect(() => {
    if (!chosen) return
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cancel()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [chosen, cancel])

  async function send(
    { card, date }: Ask,
    { undoable = true, confirmed = false } = {}
  ) {
    setBusy(true)
    setNote(null)
    setPlaced({ id: card.id, date })
    const result = await moveCampaignAction({
      id: card.id,
      from: card.date,
      date,
      confirmed
    }).catch(() => ({
      error: 'GROS did not answer. Reload the page to see where it is.'
    }))
    setBusy(false)
    setAsk(null)
    if ('error' in result) {
      setPlaced(null)
      setNote({ text: result.error, problem: true })
      return
    }
    if (result.state === 'confirm') {
      // Scheduled since this page was read: that needs his yes first.
      setPlaced(null)
      setAsk({ card, date })
      return
    }
    if (result.state === 'moving') setStarted(card.id)
    else
      setNote({
        text: undoable
          ? `Moved to ${whenLabel(date, null)}.`
          : `Back on ${whenLabel(date, null)}.`,
        undo:
          undoable && card.date && card.date >= today
            ? { card: { ...card, date }, date: card.date }
            : undefined
      })
    refresh()
  }
  const canDrop = (date: string) =>
    !!chosen && date >= today && date !== chosen.date
  function drop(date: string) {
    const card = chosen
    if (!card || !canDrop(date)) return
    cancel()
    if (card.move?.live) {
      setNote(null)
      setAsk({ card, date })
    } else void send({ card, date })
  }
  const working = busy || !!following

  return {
    /** Chosen by click: each day offers itself. A drag shows its own target. */
    choosing: !!chosen && !dragging,
    over,
    canDrop,
    drop,
    cards: placed
      ? cards.map((c) =>
          c.id === placed.id && c.date !== placed.date
            ? { ...c, date: placed.date }
            : c
        )
      : cards,
    canMove: (card: CampaignCard) => !!card.move && !!card.date && !working,
    choose: (card: CampaignCard) => {
      setAsk(null)
      setNote(null)
      setDragging(false)
      setChosen(card)
    },
    drag: (card: CampaignCard) => ({
      draggable: true,
      onDragStart: (event: React.DragEvent) => {
        event.dataTransfer.setData(dragType, card.id)
        event.dataTransfer.effectAllowed = 'move'
        setAsk(null)
        setNote(null)
        setDragging(true)
        setChosen(card)
      },
      onDragEnd: cancel
    }),
    target: (date: string) => ({
      onDragOver: (event: React.DragEvent) => {
        if (!dragging || !canDrop(date)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        if (over !== date) setOver(date)
      },
      onDragLeave: (event: React.DragEvent) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setOver((d) => (d === date ? null : d))
      },
      onDrop: (event: React.DragEvent) => {
        if (!dragging) return
        event.preventDefault()
        drop(date)
      }
    }),
    bar: ask ? (
      <div
        className="campaign-move-bar"
        role="group"
        aria-label="Move campaign"
      >
        <p>
          Move <strong>{ask.card.title}</strong> to{' '}
          {whenLabel(ask.date, ask.card.time)}? It moves in Klaviyo too.
        </p>
        <button
          type="button"
          className="campaign-button"
          aria-busy={busy}
          disabled={busy}
          autoFocus
          onClick={() => void send(ask, { confirmed: true })}
        >
          Move
        </button>
        <button
          type="button"
          className="campaign-text-button"
          disabled={busy}
          onClick={() => setAsk(null)}
        >
          Keep it
        </button>
      </div>
    ) : chosen && !dragging ? (
      <div className="campaign-move-bar">
        <p role="status">
          Moving <strong>{chosen.title}</strong>. Click the new day.
        </p>
        <button type="button" className="campaign-text-button" onClick={cancel}>
          Cancel
        </button>
      </div>
    ) : following ? (
      <div className="campaign-move-bar">
        <p role="status">Moving it in Klaviyo. This takes a few seconds.</p>
      </div>
    ) : note ? (
      <div className="campaign-move-bar" data-problem={note.problem}>
        <p role={note.problem ? 'alert' : 'status'}>{note.text}</p>
        {note.undo ? (
          <button
            type="button"
            className="campaign-text-button"
            aria-busy={busy}
            disabled={busy}
            onClick={() => void send(note.undo!, { undoable: false })}
          >
            Undo
          </button>
        ) : null}
        <button
          type="button"
          className="campaign-text-button"
          onClick={() => setNote(null)}
        >
          OK
        </button>
      </div>
    ) : null
  }
}

export function MoveButton({
  card,
  onMove
}: {
  card: CampaignCard
  onMove: (card: CampaignCard) => void
}) {
  return (
    <button
      type="button"
      className="campaign-move"
      aria-label={`Move ${card.title} to another day`}
      title="Move to another day"
      onClick={() => onMove(card)}
    >
      <CalendarArrowUp size={15} aria-hidden="true" />
    </button>
  )
}
