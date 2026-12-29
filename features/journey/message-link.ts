import type { Route } from 'next'
import {
  flowClaudeUrl,
  flowTextClaudeUrl
} from '@/features/client-design/skill'
import type { FlowRange } from '@/lib/providers/klaviyo/flow-totals'
import type { BuiltEmail } from './built'
import { defaultRange } from './live'

/** One message of a flow, opened in the owner's own Claude. */
export const messageClaudeUrl = (m: Pick<BuiltEmail, 'channel' | 'job'>) =>
  m.channel === 'text' ? flowTextClaudeUrl(m.job) : flowClaudeUrl(m.job)

/** The page of a flow GROS built, open at one message. */
export const builtHref = (
  id: string,
  email?: number,
  version?: 'plain',
  /** The days its numbers are for (FLOW-124). */
  range: FlowRange = defaultRange
): Route => {
  const q = new URLSearchParams()
  if (email) q.set('email', String(email))
  if (version) q.set('version', version)
  if (range !== defaultRange) q.set('days', String(range))
  const query = q.toString()
  return `/journey/built/${id}${query ? `?${query}` : ''}` as Route
}
