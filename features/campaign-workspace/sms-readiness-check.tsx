'use client'
import { useState } from 'react'
import type { SmsReadiness } from '@/lib/providers/klaviyo/sms-readiness'
import { setupCall } from './setup-client'
export function SmsReadinessCheck() {
  const [sms, setSms] = useState<SmsReadiness | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  async function check() {
    setBusy(true)
    setError('')
    try {
      setSms(
        (await setupCall<{ sms: SmsReadiness }>({ op: 'smsReadiness' })).sms
      )
    } catch {
      setError('SMS readiness could not be read. Try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section aria-label="SMS readiness">
      <button
        className="campaign-text-button"
        type="button"
        disabled={busy}
        onClick={() => void check()}
      >
        {busy ? 'Checking SMS…' : 'Check SMS readiness'}
      </button>
      {sms ? (
        <p role="status">
          {sms.configured
            ? `Approved SMS senders: ${sms.countries.join(', ')}. Recipient consent, exclusions and quiet hours still need verification before SMS can be scheduled.`
            : sms.reason}
        </p>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
    </section>
  )
}
