import type { Route } from 'next'
import {
  flowClaudeUrl,
  flowTextClaudeUrl
} from '@/features/client-design/skill'
import type { BuiltEmail } from './built'

/** One message of a flow, opened in the owner's own Claude. */
export const messageClaudeUrl = (m: Pick<BuiltEmail, 'channel' | 'job'>) =>
  m.channel === 'text' ? flowTextClaudeUrl(m.job) : flowClaudeUrl(m.job)

/** The page of a flow GROS built, open at one message. */
export const builtHref = (
  id: string,
  email?: number,
  version?: 'plain'
): Route => {
  const q = new URLSearchParams()
  if (email) q.set('email', String(email))
  if (version) q.set('version', version)
  const query = q.toString()
  return `/journey/built/${id}${query ? `?${query}` : ''}` as Route
}
