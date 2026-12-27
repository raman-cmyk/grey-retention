'use client'

import { RefreshCw } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { syncKlaviyoCampaigns, type CampaignSyncAnswer } from './actions'

type Sync = (input: { force: boolean }) => Promise<CampaignSyncAnswer>

/** Coming back to an open tab syncs again after this long. */
const returnGapMs = 2 * 60_000

/** "2 min ago", "just now", "3 h ago", "Dec 16". */
export function syncedLabel(pulledAt: string | null, now: number) {
  if (!pulledAt) return 'not synced yet'
  const minutes = Math.floor((now - Date.parse(pulledAt)) / 60_000)
  if (minutes < 1) return 'synced just now'
  if (minutes < 60) return `synced ${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `synced ${hours} h ago`
  return `synced ${new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric'
  }).format(new Date(pulledAt))}`
}

/**
 * KLV-MIRROR: "Klaviyo · synced 2 min ago" with a Sync button. Opening
 * Campaigns asks for a pull (the server skips it when the last one is
 * under 2 minutes old) and refreshes the calendar when something changed.
 * Coming back to a tab left open does the same, and also refreshes when the
 * hourly run pulled in the meantime: this page has not shown that yet.
 * Hidden when the workspace is not connected live to Klaviyo.
 */
export function KlaviyoSyncPill({
  pulledAt,
  sync = syncKlaviyoCampaigns
}: {
  pulledAt: string | null
  sync?: Sync
}) {
  const router = useRouter()
  const [last, setLast] = useState(pulledAt)
  const [busy, setBusy] = useState(true)
  const [off, setOff] = useState(false)
  const [failed, setFailed] = useState(false)
  const [reason, setReason] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const started = useRef(false)
  const running = useRef(false)
  const lastRun = useRef(0)
  const shown = useRef(pulledAt)

  async function run(force: boolean, opening = false) {
    if (running.current) return
    running.current = true
    lastRun.current = Date.now()
    setBusy(true)
    setFailed(false)
    try {
      const answer = await sync({ force })
      setReason(answer.reason ?? null)
      if (answer.state === 'off') setOff(true)
      if (answer.state === 'failed') setFailed(true)
      const newer = !!answer.pulledAt && answer.pulledAt !== shown.current
      if (answer.pulledAt) {
        shown.current = answer.pulledAt
        setLast(answer.pulledAt)
      }
      if (answer.changed > 0 || (newer && !opening)) router.refresh()
    } catch {
      setFailed(true)
    } finally {
      running.current = false
      setNow(Date.now())
      setBusy(false)
    }
  }

  useEffect(() => {
    if (started.current) return
    started.current = true
    void run(false, true)
    // Runs once when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const onReturn = useEffectEvent(() => {
    if (off || document.visibilityState !== 'visible') return
    if (Date.now() - lastRun.current >= returnGapMs) void run(false)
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
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(tick)
  }, [])

  if (off) return null
  const label = busy
    ? 'Syncing Klaviyo…'
    : failed
      ? 'Klaviyo sync failed'
      : `Klaviyo · ${syncedLabel(last, now)}`
  return (
    <button
      type="button"
      className="campaign-claude-activity campaign-klaviyo-sync"
      onClick={() => void run(true)}
      disabled={busy}
      aria-busy={busy}
      title={
        reason
          ? `Pull the latest campaigns from Klaviyo (last answer: ${reason})`
          : 'Pull the latest campaigns from Klaviyo'
      }
      data-reason={reason ?? undefined}
    >
      <RefreshCw size={15} aria-hidden="true" />
      <span className="campaign-claude-label">{label}</span>
    </button>
  )
}
