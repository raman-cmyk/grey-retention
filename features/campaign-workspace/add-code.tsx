'use client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { parseCode, parsePercent } from '@/features/offers/fields'

/**
 * CAMP-SEQ-PLAN-001: a code he already has in his store, added inside the
 * chat. Saved with the same command as in Settings, which checks it again.
 */
export function AddCode({
  most,
  today,
  save,
  cancel,
  limits
}: {
  /** The biggest discount he allows; null when he never set one. */
  most: number | null | undefined
  today: string
  /** Says what is wrong, or null once the code is chosen. */
  save: (form: FormData) => Promise<string | null>
  cancel: () => void
  /** Where he changes the biggest discount. */
  limits: ReactNode
}) {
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
      return setError('Write the code exactly as it works in your store.')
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
      setError('The code could not be saved. Try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      ref={form}
      className="campaign-chat-card campaign-send-card"
      aria-label="Add a code"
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
            min={today}
          />
        </label>
      </div>
      <div className="campaign-send-confirm">
        <button type="button" className="campaign-text-button" onClick={cancel}>
          Cancel
        </button>
        <span>It must already work in your store</span>
        <button
          type="submit"
          className="campaign-button"
          aria-busy={busy}
          disabled={busy}
        >
          Use this code
        </button>
      </div>
    </form>
  )
}
