'use client'

import { createContext, useContext, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { CampaignPlan } from './contracts'
import { planMonth, type StackedPlans } from './plan-approval'
import { approvePlan } from './plan-approval-actions'

/**
 * Set in Plan my month: the months that hold ideas of older plans. Approving
 * replaces the ones of its own month.
 */
export const OlderIdeasContext = createContext<ReadonlySet<string> | null>(null)

/** PLAN-APPROVE-001: nothing is on the calendar before he presses this. */
/**
 * Plans from before Approve plan lie on top of each other in a month. Nothing
 * goes away until the owner presses, and only in this month.
 */
export function KeepNewestPlan({
  stacked,
  older
}: {
  stacked: StackedPlans
  /** Ideas of other plans on the calendar in this month. */
  older: number
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<string | null>(null)
  const month = new Date(stacked.month + '-01T12:00:00Z').toLocaleDateString(
    'en-US',
    { month: 'long', timeZone: 'UTC' }
  )
  async function keep() {
    setBusy(true)
    setError('')
    request.current ??= crypto.randomUUID()
    const result = await approvePlan({
      chat: stacked.chat,
      request: request.current,
      replaces: true,
      plan: stacked.plan
    }).catch(() => ({ error: 'Your plan could not be saved. Try again.' }))
    setBusy(false)
    if ('error' in result) setError(result.error)
    else router.refresh()
  }
  return (
    <div className="campaign-deleted-notes campaign-waiting-plan">
      <p role={error ? 'alert' : undefined}>
        {error ||
          `${month} has more than one plan. Keeping only the newest takes ${older} older ${older === 1 ? 'idea' : 'ideas'} off the calendar. Emails you already made stay.`}
      </p>
      <button
        type="button"
        className="campaign-text-button"
        disabled={busy}
        aria-busy={busy || undefined}
        onClick={() => void keep()}
      >
        Keep only the newest
      </button>
    </div>
  )
}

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
