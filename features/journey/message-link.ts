import {
  flowClaudeUrl,
  flowTextClaudeUrl
} from '@/features/client-design/skill'
import type { BuiltEmail } from './built'

/** One message of a flow, opened in the owner's own Claude. */
export const messageClaudeUrl = (m: Pick<BuiltEmail, 'channel' | 'job'>) =>
  m.channel === 'text' ? flowTextClaudeUrl(m.job) : flowClaudeUrl(m.job)
