import type { AudiencesView } from '@/features/audiences/read-model'

/**
 * Why the circles show no people, or old ones, in the owner's words; null
 * when there is nothing to say. "First" is counted from the whole order
 * history: without it only the subscribers may be known.
 */
export function uncounted(
  audiences: AudiencesView,
  sample: boolean
): string | null {
  if (audiences.state === 'unavailable')
    return `Your customers are not counted yet. ${audiences.reason}`
  if (audiences.state !== 'ready' || audiences.sample !== sample) return null
  const { insights, stale } = audiences
  if (typeof insights.people?.first === 'number')
    return stale ? `These numbers are from an earlier count. ${stale}` : null
  if (stale) return `Your customers are not counted yet. ${stale}`
  return 'window' in insights && !insights.window.complete
    ? 'Your customers are not counted yet. GROS could not read all of your orders in time'
    : 'Your customers are not counted yet'
}
