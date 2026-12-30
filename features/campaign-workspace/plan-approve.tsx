'use client'

import { createContext, useContext, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { CampaignPlan } from './contracts'
import { planMonth } from './plan-approval'
import { approvePlan } from './plan-approval-actions'

/**
 * Set in Plan my month: the months that hold ideas of older plans. Approving
 * replaces the ones of its own month.
 */
export const OlderIdeasContext = createContext<ReadonlySet<string> | null>(null)

/** PLAN-APPROVE-001: nothing is on the calendar before he presses this. */
export function PlanApprove({
  chat,
  plan,
  approved,
  disabled
}: {
  chat: string
  plan: CampaignPlan
  approved: boolean
  disabled: boolean
}) {
  const router = useRouter()
  const older = useContext(OlderIdeasContext)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  // The same press again after a lost answer never approves twice.
  const request = useRef<string | null>(null)
  const replaces = !!older?.has(planMonth(plan.campaigns))
  if (approved || done) return <p role="status">Approved</p>
  async function approve() {
    setBusy(true)
    setError('')
    request.current ??= crypto.randomUUID()
    const result = await approvePlan({
      chat,
      request: request.current,
      replaces,
      plan
    }).catch(() => ({ error: 'Your plan could not be approved. Try again.' }))
    setBusy(false)
    if ('error' in result) setError(result.error)
    else {
      setDone(true)
      router.refresh()
    }
  }
  return (
    <>
      <div className="campaign-plan-approve">
        <p>
          Not on your calendar yet.
          {replaces
            ? ' Approving replaces the older ideas of this month. Emails you already made stay.'
            : ''}
        </p>
        <button
          type="button"
          className="campaign-button"
          disabled={busy || disabled}
          aria-busy={busy || undefined}
          onClick={() => void approve()}
        >
          Approve plan
        </button>
      </div>
      {error ? <p role="alert">{error}</p> : null}
    </>
  )
}
