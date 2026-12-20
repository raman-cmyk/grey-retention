'use client'

import { RefreshCw } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { syncKlaviyoCampaigns, type CampaignSyncAnswer } from './actions'

type Sync = (input: { force: boolean }) => Promise<CampaignSyncAnswer>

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

  async function run(force: boolean) {
    setBusy(true)
    setFailed(false)
    try {
      const answer = await sync({ force })
      setReason(answer.reason ?? null)
      if (answer.state === 'off') setOff(true)
      if (answer.state === 'failed') setFailed(true)
      if (answer.pulledAt) setLast(answer.pulledAt)
      if (answer.changed > 0) router.refresh()
    } catch {
      setFailed(true)
    } finally {
      setNow(Date.now())
      setBusy(false)
    }
  }

  useEffect(() => {
    if (started.current) return
    started.current = true
    void run(false)
    // Runs once when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
