'use client'
import { useEffect, useId, useRef, useState } from 'react'
import { Check, Sparkles, X } from 'lucide-react'
import type { SegmentChannel, SegmentProposal } from './describe'
import type { MadeSegment, SegmentAnswer } from './service'
import styles from './segment-maker.module.css'

async function call<T extends SegmentAnswer>(input: unknown): Promise<T> {
  const response = await fetch('/api/v1/campaign-segments', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify(input)
  })
  const body = await response.json().catch(() => null)
  if (!response.ok || !body || body.error)
    throw new Error(body?.error ?? 'GROS did not answer. Try again.')
  return body as T
}
const words = (error: unknown) =>
  error instanceof TypeError || !(error instanceof Error)
    ? 'The connection was interrupted. Try again.'
    : error.message

/** Undefined while Klaviyo counts; null when it took too long. */
export function useSegmentPeople(id: string | undefined) {
  const [counted, setCounted] = useState<{
    id: string
    people: number | null
  }>()
  useEffect(() => {
    if (!id) return
    let live = true
    let timer: ReturnType<typeof setTimeout>
    let tries = 0
    async function count() {
      const answer = await call<{ people: number | null }>({
        op: 'people',
        id
      }).catch(() => ({ people: null }))
      if (!live) return
      if (answer.people !== null) setCounted({ id: id!, people: answer.people })
      else if (++tries >= 15) setCounted({ id: id!, people: null })
      else timer = setTimeout(() => void count(), 3000)
    }
    void count()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [id])
  return counted?.id === id ? counted?.people : undefined
}

type Read = { text: string; proposal: SegmentProposal }

export type SegmentMaking = ReturnType<typeof useMaking>
/** GROS reads the words and makes the segment in Klaviyo. */
export function useMaking(
  channel: SegmentChannel,
  onMade: (segment: MadeSegment) => void,
  propose = false
) {
  const [read, setRead] = useState<Read | null>(null)
  const [busy, setBusy] = useState<'reading' | 'making' | null>(null)
  const [error, setError] = useState('')
  const [made, setMade] = useState<MadeSegment | null>(null)
  const open = useRef(true)
  useEffect(() => {
    open.current = true
    return () => {
      open.current = false
    }
  }, [])
  async function make(said: string) {
    if (busy || said.length < 3) return
    setBusy('reading')
    setError('')
    setMade(null)
    try {
      if (propose) {
        const answer = await call<{
          proposed: MadeSegment
          proposal: SegmentProposal
        }>({ op: 'propose', channel, words: said })
        if (!open.current) return
        setRead({ text: said, proposal: answer.proposal })
        setMade(answer.proposed)
        onMade(answer.proposed)
        return
      }
      // Kept for a second try, so the same words never make two segments.
      const proposal =
        read?.text === said
          ? read.proposal
          : (
              await call<{ proposal: SegmentProposal }>({
                op: 'describe',
                channel,
                words: said
              })
            ).proposal
      // He went on while GROS was reading: nothing is made.
      if (!open.current) return
      setRead({ text: said, proposal })
      setBusy('making')
      const answer = await call<{ made: MadeSegment }>({
        op: 'create',
        channel,
        words: said,
        segment: proposal.segment
      })
      setMade(answer.made)
      onMade(answer.made)
    } catch (e) {
      setError(words(e))
    } finally {
      setBusy(null)
    }
  }
  return { read, busy, error, setError, made, make }
}

/**
 * The people GROS already understood in the chat, without the window to
 * describe them in. The chat holds the making, so it runs once.
 */
export function MakeHeardSegment({
  making,
  press,
  propose = false
}: {
  propose?: boolean
  making: Pick<SegmentMaking, 'busy' | 'error'>
  press: () => void
}) {
  return (
    <>
      <button
        type="button"
        className={styles.heard}
        disabled={!!making.busy}
        aria-busy={!!making.busy}
        onClick={press}
      >
        <Sparkles size={18} aria-hidden="true" />
        {propose ? 'Preview this audience' : 'Make this segment'}
      </button>
      {making.error ? (
        <p role="alert" className={styles.error}>
          {making.error}
        </p>
      ) : null}
    </>
  )
}

/** The list a "who" field shows, with the segments made in this window. */
export function useMadeSegments<T extends MadeSegment>(listed: readonly T[]) {
  const [made, setMade] = useState<MadeSegment[]>([])
  return {
    segments: [
      ...listed,
      ...made.filter(({ id }) => !listed.some((s) => s.id === id))
    ],
    add: (segment: MadeSegment) =>
      setMade((now) => [...now.filter(({ id }) => id !== segment.id), segment])
  }
}

/**
 * SEG-DESCRIBE-001: the small AI icon beside "Who". He describes the
 * people, and one press makes the segment in Klaviyo and chooses it in the
 * window he came from. Its rules are shown when it is made.
 */
export function SegmentMaker({
  channel = 'email',
  start = '',
  label,
  disabled,
  onMade,
  onDone,
  propose = false
}: {
  propose?: boolean
  channel?: SegmentChannel
  /** What is already known about the people, to begin with. */
  start?: string
  /** Words beside the icon, where there is room for them. */
  label?: string
  disabled?: boolean
  onMade: (segment: MadeSegment) => void
  /** After he read the result; not called when nobody matches. */
  onDone?: (segment: MadeSegment) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className={styles.icon}
        aria-label="Describe a segment"
        title="Describe a segment"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <Sparkles size={18} aria-hidden="true" />
        {label ? <span>{label}</span> : null}
      </button>
      {open ? (
        <MakerDialog
          propose={propose}
          channel={channel}
          start={start}
          onMade={onMade}
          onDone={onDone}
          close={() => setOpen(false)}
        />
      ) : null}
    </>
  )
}

function MakerDialog({
  channel,
  start,
  onMade,
  onDone,
  close,
  propose = false
}: {
  propose?: boolean
  channel: SegmentChannel
  start: string
  onMade: (segment: MadeSegment) => void
  onDone?: (segment: MadeSegment) => void
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const [text, setText] = useState(start.slice(0, 500))
  const { read, busy, error, setError, made, make } = useMaking(
    channel,
    onMade,
    propose
  )
  useEffect(() => {
    const el = dialog.current
    const origin = document.activeElement as HTMLElement | null
    el?.showModal()
    return () => {
      el?.close()
      origin?.focus()
    }
  }, [])
  const counted = useSegmentPeople(propose ? undefined : made?.id)
  const people = propose ? made?.people : counted

  const said = text.trim()
  function leave() {
    if (busy === 'making') return
    close()
    if (made && people !== 0) onDone?.(made)
  }
  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={title}
      onCancel={(event) => {
        // Only this window: the one under it stays open.
        event.stopPropagation()
        event.preventDefault()
        leave()
      }}
    >
      <header className={styles.header}>
        <h2 id={title}>
          {made
            ? propose
              ? 'Proposed audience'
              : 'Segment ready'
            : 'Describe a segment'}
        </h2>
        <button
          type="button"
          className={styles.close}
          aria-label="Close segment"
          disabled={busy === 'making'}
          onClick={leave}
        >
          <X size={22} aria-hidden="true" />
        </button>
      </header>
      {made ? (
        <div className={styles.body} role="status">
          <p className={styles.made}>
            <Check size={20} aria-hidden="true" />
            <strong>{made.label}</strong>
          </p>
          {read ? <Rules proposal={read.proposal} /> : null}
          <p>
            {propose
              ? people == null
                ? 'Proposed for this campaign. Audience estimate unavailable.'
                : `Estimated audience: ${people.toLocaleString('en-US')} people`
              : people === undefined
                ? 'It is in Klaviyo and chosen here. Counting the people…'
                : people === null
                  ? 'It is in Klaviyo and chosen here. Klaviyo is still counting the people.'
                  : people === 0
                    ? 'It is in Klaviyo, but nobody matches it right now. Choose another segment or describe it again.'
                    : `It is in Klaviyo and chosen here. ${people.toLocaleString('en-US')} ${people === 1 ? 'person' : 'people'}.`}
          </p>
        </div>
      ) : (
        <div className={styles.body}>
          <textarea
            // The window opens to be typed in.
            autoFocus
            aria-label="Describe the people"
            placeholder="For example: everyone who bought during Christmas"
            rows={3}
            maxLength={500}
            value={text}
            disabled={!!busy}
            onChange={(event) => {
              setText(event.target.value)
              setError('')
            }}
            onKeyDown={(event) => {
              if (
                event.key === 'Enter' &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault()
                void make(said)
              }
            }}
          />
          {error ? (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          ) : null}
        </div>
      )}
      <footer className={styles.footer}>
        {made ? (
          <button type="button" className={styles.main} onClick={leave}>
            {people === 0 ? 'Close' : 'Done'}
          </button>
        ) : (
          <button
            type="button"
            className={styles.main}
            disabled={!!busy || said.length < 3}
            aria-busy={!!busy}
            onClick={() => void make(said)}
          >
            {propose ? 'Preview audience' : 'Make segment'}
          </button>
        )}
      </footer>
    </dialog>
  )
}

function Rules({ proposal }: { proposal: SegmentProposal }) {
  return (
    <div className={styles.rules}>
      <p>People who</p>
      <ul>
        {proposal.who.map((rule) => (
          <li key={rule}>{rule}</li>
        ))}
      </ul>
      {proposal.not.length ? (
        <>
          <p>Not people who</p>
          <ul>
            {proposal.not.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  )
}
