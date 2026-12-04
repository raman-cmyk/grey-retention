import type { FormResult } from '@/components/ui/action-form'
import type { InboxStep } from '../step'

const emails = (n: number) => (n === 1 ? '1 email' : `${n} emails`)

/**
 * What one read of the inbox (Sync now, GROS-INS-003) did, in plain words.
 * Pure, for tests.
 */
export function syncWords(step: InboxStep): FormResult {
  if (!step.ready) return { error: `The inbox is not set up: ${step.reason}` }
  const run = step.run
  if (run.state === 'failed')
    return {
      error: `The inbox could not be read (${run.code}). Try again in a few minutes.`
    }
  if (run.state !== 'done')
    return run.state === 'busy'
      ? { message: 'The inbox is being read right now. Reload in a minute.' }
      : {
          error:
            'The inbox is paused after Gmail refused its login. Check the inbox settings in Vercel; it tries again by itself.'
        }
  return {
    message: [
      `Read the inbox: ${run.recorded ? emails(run.recorded) : 'no emails'} new.`,
      run.unassigned
        ? `${emails(run.unassigned)} from senders with no brand yet (see the sender list).`
        : '',
      run.more
        ? 'More are waiting: press Sync now again, or they come in the next scheduled read.'
        : ''
    ]
      .filter(Boolean)
      .join(' ')
  }
}
