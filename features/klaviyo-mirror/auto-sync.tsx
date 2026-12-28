'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useEffectEvent, useRef } from 'react'
import { onSyncAnswer, syncKlaviyo } from '@/features/connections/status-store'
import type { CampaignSyncAnswer } from './actions'

/** Coming back to an open tab syncs again after this long. */
const returnGapMs = 2 * 60_000

/**
 * KLV-MIRROR: opening Campaigns asks for a pull (the server skips it when
 * the last one is under 2 minutes old) and refreshes the calendar when
 * something changed. Coming back to a tab left open does the same, and also
 * refreshes when the hourly run pulled in the meantime: this page has not
 * shown that yet. A sync from the top bar (NAV-STATUS-001) refreshes it too.
 * Draws nothing: the bar shows the state.
 */
export function KlaviyoAutoSync({ pulledAt }: { pulledAt: string | null }) {
  const router = useRouter()
  const started = useRef(false)
  const opening = useRef(true)
  const off = useRef(false)
  const lastRun = useRef(0)
  const shown = useRef(pulledAt)

  const onAnswer = useEffectEvent((answer: CampaignSyncAnswer) => {
    const first = opening.current
    opening.current = false
    off.current = answer.state === 'off'
    lastRun.current = Date.now()
    const newer = !!answer.pulledAt && answer.pulledAt !== shown.current
    if (answer.pulledAt) shown.current = answer.pulledAt
    if (answer.changed > 0 || (newer && !first)) router.refresh()
  })
  useEffect(() => onSyncAnswer((answer) => onAnswer(answer)), [])
  useEffect(() => {
    if (started.current) return
    started.current = true
    void syncKlaviyo(false)
  }, [])
  const onReturn = useEffectEvent(() => {
    if (off.current || document.visibilityState !== 'visible') return
    if (Date.now() - lastRun.current < returnGapMs) return
    lastRun.current = Date.now()
    void syncKlaviyo(false)
  })
  useEffect(() => {
    const back = () => onReturn()
    document.addEventListener('visibilitychange', back)
    window.addEventListener('focus', back)
    return () => {
      document.removeEventListener('visibilitychange', back)
      window.removeEventListener('focus', back)
    }
  }, [])
  return null
}
