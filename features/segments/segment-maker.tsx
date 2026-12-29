'use client'
import { useEffect, useId, useRef, useState } from 'react'
import { Check, Sparkles, X } from 'lucide-react'
import { orderUpdateDays } from './rules'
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

const examples = [
  'Bought twice or more, but not in the last 60 days',
  'Looked at a product this month and never ordered',
  'My best customers in the United States'
]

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
 * people, reads the rules GROS heard, and the segment is made in Klaviyo
 * and chosen in the window he came from.
 */
export function SegmentMaker({
  channel = 'email',
  start = '',
  label,
  disabled,
  onMade
}: {
  channel?: SegmentChannel
  /** What is already known about the people, to begin with. */
  start?: string
  /** Words beside the icon, where there is room for them. */
  label?: string
  disabled?: boolean
  onMade: (segment: MadeSegment) => void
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
          channel={channel}
          start={start}
          onMade={onMade}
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
  close
}: {
  channel: SegmentChannel
  start: string
  onMade: (segment: MadeSegment) => void
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const [text, setText] = useState(start.slice(0, 500))
  const [read, setRead] = useState<{
    text: string
    proposal: SegmentProposal
  } | null>(null)
  const [busy, setBusy] = useState<'reading' | 'making' | null>(null)
  /** It is news about their order: openers or not. */
  const [order, setOrder] = useState(false)
  const [error, setError] = useState('')
  const [made, setMade] = useState<MadeSegment | null>(null)
  /** Undefined while Klaviyo counts; null when it took too long. */
  const [people, setPeople] = useState<number | null>()
  useEffect(() => {
    const el = dialog.current
    const origin = document.activeElement as HTMLElement | null
    el?.showModal()
    return () => {
      el?.close()
      origin?.focus()
    }
  }, [])
  const id = made?.id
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
      if (answer.people !== null) setPeople(answer.people)
      else if (++tries >= 15) setPeople(null)
      else timer = setTimeout(() => void count(), 3000)
    }
    void count()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [id])

  const said = text.trim()
  // Rules he read belong to the words they were read from.
  const proposal = read?.text === said ? read.proposal : null
  async function describe() {
    if (busy || said.length < 3) return
    setBusy('reading')
    setError('')
    try {
      const answer = await call<{ proposal: SegmentProposal }>({
        op: 'describe',
        channel,
        words: said
      })
      setRead({ text: said, proposal: answer.proposal })
      setOrder(!!answer.proposal.order?.on)
    } catch (e) {
      setError(words(e))
    } finally {
      setBusy(null)
    }
  }
  async function make() {
    if (busy || !proposal) return
    setBusy('making')
    setError('')
    try {
      const answer = await call<{ made: MadeSegment }>({
        op: 'create',
        channel,
        words: said,
        ...(order && proposal.order
          ? { segment: proposal.order.segment, orderUpdate: true }
          : { segment: proposal.segment })
      })
      setMade(answer.made)
      onMade(answer.made)
    } catch (e) {
      setError(words(e))
    } finally {
      setBusy(null)
    }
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
        if (busy !== 'making') close()
      }}
    >
      <header className={styles.header}>
        <h2 id={title}>{made ? 'Segment ready' : 'Describe a segment'}</h2>
        <button
          type="button"
          className={styles.close}
          aria-label="Close segment"
          disabled={busy === 'making'}
          onClick={close}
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
          <p>
            {people === undefined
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
            placeholder="People who…"
            rows={3}
            maxLength={500}
            value={text}
            disabled={busy === 'making'}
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
                if (!proposal) void describe()
              }
            }}
          />
          {!said ? (
            <div className={styles.examples} role="group" aria-label="Examples">
              {examples.map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => setText(example)}
                >
                  {example}
                </button>
              ))}
            </div>
          ) : null}
          {proposal ? (
            <Rules
              proposal={proposal}
              order={order}
              setOrder={busy ? undefined : setOrder}
            />
          ) : busy === 'reading' ? (
            <p role="status">Reading it…</p>
          ) : null}
          {error ? (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          ) : null}
        </div>
      )}
      <footer className={styles.footer}>
        {made ? (
          <button type="button" className={styles.main} onClick={close}>
            {people === 0 ? 'Close' : 'Done'}
          </button>
        ) : proposal ? (
          <button
            type="button"
            className={styles.main}
            disabled={!!busy}
            onClick={() => void make()}
          >
            {busy ? 'Making it in Klaviyo…' : 'Make segment'}
          </button>
        ) : (
          <button
            type="button"
            className={styles.main}
            disabled={!!busy || said.length < 3}
            onClick={() => void describe()}
          >
            {busy ? 'Reading…' : 'Show the rules'}
          </button>
        )}
      </footer>
    </dialog>
  )
}

function Rules({
  proposal,
  order,
  setOrder
}: {
  proposal: SegmentProposal
  order: boolean
  /** Left out while the segment is being made. */
  setOrder?: (on: boolean) => void
}) {
  const forOrder = order && proposal.order
  return (
    <div className={styles.rules} role="status">
      <strong>{(forOrder || proposal).segment.name}</strong>
      <p>
        {proposal.who.length ? 'People who' : 'Everyone on your email list'}
      </p>
      {proposal.who.length ? (
        <ul>
          {proposal.who.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
      ) : null}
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
      {proposal.order ? (
        <label className={styles.order}>
          <input
            type="checkbox"
            // Of no form: Enter here must not submit the window underneath.
            form="none"
            checked={order}
            disabled={!setOrder || proposal.order.only}
            onChange={(event) => setOrder?.(event.target.checked)}
          />
          This email is news about their order, like a late delivery
        </label>
      ) : null}
      {forOrder ? (
        <p className={styles.added}>
          <strong>GROS also adds:</strong> only people who ordered in the last{' '}
          {orderUpdateDays} days. They get it even if they never open emails.
          Use this segment only for news about an order.
        </p>
      ) : proposal.added ? (
        <p className={styles.added}>
          <strong>GROS also adds:</strong> only people who {proposal.added}.
          Everyone else in this group is left out and will not get the email.
        </p>
      ) : null}
      {proposal.leftOut ? (
        <p className={styles.error}>Not included: {proposal.leftOut}</p>
      ) : null}
    </div>
  )
}
