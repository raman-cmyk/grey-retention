'use client'
import { usePressed } from '@/components/ui/use-pressed'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { SegmentSelect } from '@/features/segments/segment-select'
import type { MadeSegment } from '@/features/segments/service'
import {
  offerLine,
  psMark,
  seenText,
  type Letter
} from '@/features/letter/letter'
import { setupCall } from './setup-client'
import { isMessage, type SetupInput } from './setup-contract'

type Options = {
  timezone: string
  audiences: { id: string; label: string }[]
  offers: { code: string; percent: number }[]
}

/**
 * GROS-ASK-003: a text email needs no design, so GROS writes it and shows it
 * right in the chat. What he reads is exactly what is created. He changes it
 * by telling GROS, or changes who gets it, when, and the discount here.
 */
export function LetterCheck({
  input,
  options,
  today,
  held,
  busy: saving = false,
  start,
  rewrite,
  onRewrite,
  change,
  onMade,
  toDesigns,
  create,
  note
}: {
  input: SetupInput
  options: Options
  today: string
  /** Saving, building, or GROS is answering him. */
  held: boolean
  /** The email is being saved: its button shows it. */
  busy?: boolean
  /** What is known about a group without a segment. */
  start?: string
  /** What he asked GROS to change in the words. */
  rewrite?: { id: string; ask: string } | null
  /** That change is being written. */
  onRewrite?: (id: string) => void
  change: (patch: Partial<SetupInput>) => void
  onMade: (segment: MadeSegment) => void
  toDesigns: () => void
  create: () => void
  note?: ReactNode
}) {
  const [writing, setWriting] = useState(false)
  const [error, setError] = useState('')
  const letter = input.letter
  const latest = useRef({ input, change })
  useEffect(() => {
    latest.current = { input, change }
  })
  // An answer that comes after he left is dropped.
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const lastAsk = useRef<string>(undefined)
  const write = useCallback(async (ask?: string) => {
    const { letter: previous, ...now } = latest.current.input
    lastAsk.current = ask
    setWriting(true)
    setError('')
    try {
      const made = await setupCall<{ letter: Letter }>({
        op: 'letter',
        request: crypto.randomUUID(),
        input: now,
        ...(ask ? { change: { ask, ...(previous ? { previous } : {}) } } : {})
      })
      if (mounted.current) latest.current.change({ letter: made.letter })
    } catch (e) {
      if (mounted.current)
        setError(
          e instanceof Error ? e.message : 'GROS could not write it just now.'
        )
    } finally {
      if (mounted.current) setWriting(false)
    }
  }, [])

  // What the words depend on. Who and when never write it again.
  const about = JSON.stringify([input.brief, input.offerCode, input.productIds])
  const wrote = useRef('')
  const done = useRef('')
  // One writing at a time: a change he asks for meanwhile is next.
  useEffect(() => {
    if (writing || !input.audience) return
    const asked = rewrite && done.current !== rewrite.id ? rewrite : null
    if (!asked && (letter || wrote.current === about)) return
    wrote.current = about
    if (asked) {
      done.current = asked.id
      onRewrite?.(asked.id)
    }
    void write(asked?.ask)
  }, [about, letter, input.audience, write, writing, rewrite, onRewrite])

  // A change he asked for is always in the email he creates.
  const working = usePressed(saving)
  const busy = held || writing || !!rewrite
  return (
    <div className="campaign-letter-check">
      {letter ? (
        <article
          className="campaign-letter-paper"
          aria-label="Your email"
          aria-busy={writing}
        >
          <header>
            <strong>{letter.subject}</strong>
            {letter.preheader ? <span>{letter.preheader}</span> : null}
          </header>
          {letter.greeting ? <p>{letter.greeting}</p> : null}
          {letter.body.map((text, index) => (
            <p key={index}>{seenText(text)}</p>
          ))}
          {letter.offer ? <p>{offerLine(letter.offer)}</p> : null}
          <p>
            {letter.signoff}
            <br />
            {letter.signature}
            {letter.role ? (
              <>
                <br />
                {letter.role}
              </>
            ) : null}
          </p>
          {letter.ps ? (
            <p>P.S. {seenText(letter.ps.replace(psMark, ''))}</p>
          ) : null}
        </article>
      ) : null}
      {writing ? (
        <p role="status">
          {letter ? 'Changing your email…' : 'Writing your email…'}
        </p>
      ) : error ? (
        <p role="alert" className="campaign-modal-error">
          {error}{' '}
          <button
            type="button"
            className="campaign-text-button"
            onClick={() => void write(lastAsk.current)}
          >
            Try again
          </button>
        </p>
      ) : !input.audience ? (
        <p>Choose who gets it, then I write it.</p>
      ) : null}
      <fieldset disabled={busy} className="campaign-letter-facts">
        <div className="campaign-compact-row">
          <span>Who</span>
          <SegmentSelect
            label="Who"
            required
            segments={options.audiences}
            value={input.audience}
            empty="Choose who gets it"
            start={start}
            choose={(audience) => change({ audience })}
            onMade={onMade}
          />
        </div>
        <div className="campaign-compact-row">
          <span>When</span>
          <div className="campaign-compact-date">
            <input
              type="date"
              aria-label="Date"
              min={today}
              required
              value={input.date}
              onChange={(e) => change({ date: e.target.value })}
            />
            <input
              type="time"
              aria-label={`Time · ${options.timezone}`}
              required
              value={input.time}
              onChange={(e) => change({ time: e.target.value })}
            />
          </div>
        </div>
        {options.offers.length ? (
          <label className="campaign-compact-row">
            <span>Discount</span>
            <select
              aria-label="Discount"
              value={input.offerCode ?? ''}
              onChange={(e) => change({ offerCode: e.target.value || null })}
            >
              <option value="">No discount</option>
              {options.offers.map(({ code, percent }) => (
                <option key={code} value={code}>
                  {percent}% off · {code}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <button
          type="button"
          className="campaign-text-button"
          onClick={toDesigns}
        >
          Make it a designed email
        </button>
      </fieldset>
      <div className="campaign-compact-footer campaign-modal-footer">
        <span>{note}</span>
        <button
          type="button"
          className="campaign-button"
          disabled={
            busy ||
            !input.audience ||
            !input.date ||
            !input.time ||
            // A sale can still go out plain; his own message never does.
            (!letter && !(error && !isMessage(input)))
          }
          {...working('create')}
          onClick={create}
        >
          Create this email
        </button>
      </div>
    </div>
  )
}
