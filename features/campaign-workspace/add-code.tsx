'use client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { parseCode, parsePercent } from '@/features/offers/fields'
import type { NewCodeStart } from './send-brief'

/** `add`: a code he has. `make`: a new one, made in his Shopify store. */
export type CodeWay = 'add' | 'make'

/**
 * A code inside the chat. CAMP-SEQ-PLAN-001: one he already has in his
 * store, saved with the same command as in Settings. OFFER-CODES-001: a new
 * one, which only his press makes; it says what the code does first.
 */
export function AddCode({
  way,
  start,
  most,
  today,
  save,
  cancel,
  limits,
  connect
}: {
  way: CodeWay
  /** What he and GROS said about it already. */
  start?: NewCodeStart
  /** The biggest discount he allows; null when he never set one. */
  most: number | null | undefined
  today: string
  /** Says what is wrong, or null once the code is chosen. */
  save: (form: FormData) => Promise<string | null>
  cancel: () => void
  /** Where he changes the biggest discount. */
  limits: ReactNode
  /** The way to let GROS make codes, when it can not yet. */
  connect?: ReactNode
}) {
  const make = way === 'make'
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ReactNode>(null)
  const form = useRef<HTMLFormElement>(null)
  // Opened, or said what is wrong: all of it is in view.
  useEffect(() => {
    form.current?.scrollIntoView?.({ block: 'end' })
  }, [error])
  async function submit(form: FormData) {
    const percent = parsePercent(form.get('percent'), 1)
    if (!parseCode(form.get('code')))
      return setError(
        make
          ? 'Name the code with 3 to 40 letters, numbers, - or _.'
          : 'Write the code exactly as it works in your store.'
      )
    if (percent === null)
      return setError('Enter a whole percent from 1 to 100.')
    // Nothing is saved that no email could ever use.
    if (most !== undefined && percent > (most ?? 0))
      return setError(
        <>
          {most
            ? `The most you allow is ${most}% off.`
            : 'You allow no discounts yet.'}{' '}
          {limits}
        </>
      )
    setBusy(true)
    setError(null)
    try {
      setError(await save(form))
    } catch {
      setError(
        make
          ? 'GROS could not finish this. Press again: a code is never made twice.'
          : 'The code could not be saved. Try again.'
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      ref={form}
      className="campaign-chat-card campaign-send-card"
      aria-label={make ? 'Make a new code' : 'Add a code'}
      onSubmit={(event) => {
        event.preventDefault()
        void submit(new FormData(event.currentTarget))
      }}
    >
      {error ? (
        <p role="alert" className="campaign-modal-error">
          {error}
        </p>
      ) : null}
      <div className="campaign-add-code">
        <label>
          <span>Code</span>
          <input
            className="campaign-input"
            name="code"
            defaultValue={start?.code}
            maxLength={40}
            autoComplete="off"
            required
          />
        </label>
        <label>
          <span>Percent off</span>
          <input
            className="campaign-input"
            name="percent"
            defaultValue={start?.percent}
            inputMode="numeric"
            maxLength={3}
            autoComplete="off"
            required
          />
        </label>
        <label>
          <span>Last day (optional)</span>
          <input
            className="campaign-input"
            type="date"
            name="expires"
            defaultValue={start?.expires}
            min={today}
          />
        </label>
      </div>
      <div className="campaign-send-confirm">
        <button type="button" className="campaign-text-button" onClick={cancel}>
          Cancel
        </button>
        <span>
          {make
            ? 'Works on your whole store, once per customer'
            : 'It must already work in your store'}
        </span>
        <button type="submit" className="campaign-button" disabled={busy}>
          {make
            ? busy
              ? 'Making…'
              : 'Make this code'
            : busy
              ? 'Saving…'
              : 'Use this code'}
        </button>
      </div>
      {connect}
    </form>
  )
}
