'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, X } from 'lucide-react'
import { syncKlaviyo } from '@/features/connections/status-store'
import { openDay, type ClosedDays } from '@/features/holidays/closed-days'
import { SegmentSelect } from '@/features/segments/segment-select'
import type { MadeSegment } from '@/features/segments/service'
import type { CampaignCard } from './contracts'
import type { ReuseAnswer } from './reuse-service'
import { whenLabel } from './when-label'

const nextDay = (date: string) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10)

/** The first day after today with nothing scheduled on it that he is open. */
export function freeDay(
  today: string,
  cards: CampaignCard[],
  closed?: ClosedDays[] | null
) {
  const taken = new Set(
    cards.flatMap((c) => (c.state === 'scheduled' && c.date ? [c.date] : []))
  )
  let day = openDay(nextDay(today), closed)
  while (taken.has(day)) day = openDay(nextDay(day), closed)
  return day
}

/** CAMP-REUSE-001: the same email again. Only the day and segment are asked. */
export function ReuseDialog({
  card,
  cards,
  closed,
  today,
  timezone,
  audiences,
  onMade,
  close
}: {
  card: CampaignCard
  cards: CampaignCard[]
  closed?: ClosedDays[] | null
  today: string
  timezone: string
  audiences: { id: string; label: string }[]
  /** He made a segment here: the page adds it to `audiences`. */
  onMade: (segment: MadeSegment) => void
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const submitting = useRef(false)
  const [date, setDate] = useState(() => freeDay(today, cards, closed))
  const [time, setTime] = useState(card.time?.slice(0, 5) ?? '10:00')
  /** What the owner picked; until then, the segment it went to. */
  const [picked, setPicked] = useState<string | null>(null)
  /** Undefined while asking Klaviyo; null when it did not say. */
  const [sentTo, setSentTo] = useState<string[] | null>()
  const same = audiences.find(({ id }) => sentTo?.includes(id))
  const audience = picked ?? same?.id ?? ''
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [answer, setAnswer] = useState<ReuseAnswer | null>(null)
  useEffect(() => {
    const el = dialog.current
    el?.showModal()
    return () => el?.close()
  }, [])
  useEffect(() => {
    const stop = new AbortController()
    fetch(
      `/api/v1/campaign-reuse?campaign=${encodeURIComponent(card.klaviyoCampaignId ?? '')}`,
      { signal: stop.signal, cache: 'no-store' }
    )
      .then((response) => response.json())
      .then((body: { sentTo?: string[] | null }) =>
        setSentTo(body.sentTo ?? null)
      )
      .catch(() => {
        if (!stop.signal.aborted) setSentTo(null)
      })
    return () => stop.abort()
  }, [card.klaviyoCampaignId])
  function change(set: () => void) {
    setError('')
    set()
  }
  async function ask(op: 'schedule' | 'check') {
    if (submitting.current) return
    submitting.current = true
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/v1/campaign-reuse', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          op,
          message: card.klaviyoMessageId,
          audience,
          date,
          time,
          timezone,
          confirmed: true
        })
      })
      const body = (await response.json()) as ReuseAnswer | { error: string }
      if ('error' in body) setError(body.error)
      else {
        setAnswer((old) => ({ ...body, url: body.url ?? old?.url ?? null }))
        if (body.state === 'scheduled') void syncKlaviyo(true)
      }
    } catch {
      // The answer was lost, so it may be scheduled: only look from now on.
      setAnswer((old) => old ?? { state: 'unknown', url: null })
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }
  const place = timezone.split('/').at(-1)!.replace(/_/g, ' ')
  const when = `${whenLabel(date, time)}, ${place} time`
  const title = !answer
    ? 'Use again'
    : answer.state === 'scheduled'
      ? 'Scheduled in Klaviyo'
      : 'Check this in Klaviyo'
  return (
    <dialog
      ref={dialog}
      className="campaign-dialog campaign-reuse-dialog"
      aria-labelledby="campaign-reuse-title"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) close()
      }}
    >
      <header className="campaign-dialog-header">
        <h2 id="campaign-reuse-title">{title}</h2>
        <button
          type="button"
          className="campaign-icon-button"
          aria-label="Close use again"
          disabled={busy}
          onClick={close}
        >
          <X size={22} />
        </button>
      </header>
      {answer ? (
        <>
          <div className="campaign-reuse-result" role="status">
            {answer.state === 'scheduled' ? (
              <span className="campaign-setup-check">
                <Check size={29} aria-hidden="true" />
              </span>
            ) : null}
            <strong>{card.title}</strong>
            <p>{when}</p>
            <p>{audiences.find(({ id }) => id === audience)?.label}</p>
            {answer.state === 'unknown' ? (
              <p>
                Klaviyo has not confirmed this send yet. Check it before you
                schedule it again.
              </p>
            ) : null}
            {error ? <p role="alert">{error}</p> : null}
          </div>
          <footer className="campaign-modal-footer campaign-reuse-footer">
            <a
              className="campaign-button secondary"
              href={answer.url ?? 'https://www.klaviyo.com/campaigns'}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open in Klaviyo
            </a>
            {answer.state === 'scheduled' ? (
              <button type="button" className="campaign-button" onClick={close}>
                Done
              </button>
            ) : (
              <button
                type="button"
                className="campaign-button"
                disabled={busy}
                aria-busy={busy}
                onClick={() => void ask('check')}
              >
                Check again
              </button>
            )}
          </footer>
        </>
      ) : (
        <form
          className="campaign-reuse-form"
          onSubmit={(event) => {
            event.preventDefault()
            void ask('schedule')
          }}
        >
          <fieldset disabled={busy} className="campaign-compact-setup">
            <p className="campaign-compact-row">
              <span>Email</span>
              <strong>{card.title}</strong>
            </p>
            <div className="campaign-compact-row">
              <span>When</span>
              <div className="campaign-compact-date">
                <input
                  type="date"
                  aria-label="Date"
                  min={today}
                  required
                  value={date}
                  onChange={(e) => change(() => setDate(e.target.value))}
                />
                <input
                  type="time"
                  aria-label={`Time · ${timezone}`}
                  required
                  value={time}
                  onChange={(e) => change(() => setTime(e.target.value))}
                />
              </div>
            </div>
            <div className="campaign-compact-row">
              <span>Who</span>
              <SegmentSelect
                label="Who"
                required
                segments={audiences}
                value={audience}
                empty={
                  sentTo === undefined
                    ? 'Finding the same segment…'
                    : 'Choose a segment'
                }
                choose={(id) => change(() => setPicked(id))}
                onMade={onMade}
              />
            </div>
          </fieldset>
          {!audiences.length ? (
            <p role="alert">
              No engaged segment is available yet.{' '}
              <a href="/audiences?tab=segments">Check audience sync</a>
            </p>
          ) : sentTo !== undefined && !same && !audience ? (
            <p>
              {sentTo
                ? 'This email did not go to an Engaged 90 or 180 day segment. Choose one of those.'
                : 'Klaviyo did not say who this email went to. Choose a segment.'}
            </p>
          ) : same && sentTo && sentTo.length > 1 ? (
            <p>
              This email went to {sentTo.length} segments or lists. This time it
              goes only to the one you choose here.
            </p>
          ) : null}
          {error ? <p role="alert">{error}</p> : null}
          <footer className="campaign-modal-footer campaign-reuse-footer">
            <button
              type="submit"
              className="campaign-button"
              disabled={busy}
              aria-busy={busy}
            >
              Schedule
            </button>
          </footer>
        </form>
      )}
    </dialog>
  )
}
