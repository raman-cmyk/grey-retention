import type { CampaignCard } from './contracts'
/** Confirmed sent wins; a newer local intent wins over the lagging sync. */
export function deliveryStatus(
  synced:
    | { status: string; sent_at: string | null; scheduled_for: string | null }
    | undefined,
  job:
    | { intent: string; state: string; send_at: string; progress: string }
    | undefined
): { state: CampaignCard['state']; label?: string; at: string | null } {
  if (synced?.status === 'sent') return { state: 'sent', at: synced.sent_at }
  if (job) {
    if (job.state === 'scheduled')
      return { state: 'scheduled', at: job.send_at }
    if (['queued', 'checking'].includes(job.state))
      return {
        state: 'working',
        label: job.intent === 'pullback' ? 'Pulling back' : 'Checking schedule',
        at: job.send_at
      }
    if (['unknown', 'blocked'].includes(job.state))
      return {
        state: 'failed',
        label:
          job.state === 'unknown' ? 'Check provider status' : 'Needs review',
        at: job.send_at
      }
    if (job.state === 'ready') return { state: 'ready', at: job.send_at }
  }
  if (synced?.status === 'scheduled')
    return { state: 'scheduled', at: synced.scheduled_for }
  return { state: 'ready', at: null }
}
