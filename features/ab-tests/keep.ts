import 'server-only'
import {
  KlaviyoError,
  mayWrite,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import { readFlowDefinition } from '@/lib/providers/klaviyo/flow-definitions'
import {
  flowStepOf,
  flowStepPath,
  sampleOf
} from '@/lib/providers/klaviyo/flow-step'
import { sendingFailureWords } from '@/features/journey/sending'
import { splitOf } from './split'

/**
 * ABT-001: the owner's "Use version A" or "Use version B". One change in
 * Klaviyo: the share of GROS's own random split becomes everyone or nobody,
 * the way Klaviyo's help says to end such a test. No step is removed, so
 * people who are already in the other version finish it.
 */
export type KeepResult =
  | { state: 'kept' }
  /** Nothing was changed. */
  | { state: 'refused'; note: string }
  /** Klaviyo was asked and did not confirm. */
  | { state: 'unsure'; note: string }

const changedWords =
  'The split was changed in Klaviyo, so GROS leaves it alone. Nothing was changed. Open the flow in Klaviyo.'

export async function keepSide(
  client: KlaviyoClient,
  flowId: string,
  side: 'a' | 'b'
): Promise<KeepResult> {
  const refused = (error: unknown): KeepResult => ({
    state: 'refused',
    note: sendingFailureWords(error)
  })
  const change = client.changeFlowStep?.bind(client)
  if (!change)
    return { state: 'refused', note: 'Klaviyo is not connected live.' }
  if (!mayWrite(client))
    return refused(
      new KlaviyoError('write_locked', { endpoint: '/api/flow-actions' })
    )
  const sample = side === 'a' ? 100 : 0
  let step
  try {
    // The flow says which step is the split; an id never comes from the page.
    const split = splitOf(await readFlowDefinition(client, flowId))
    if (!split) return { state: 'refused', note: changedWords }
    step = flowStepOf(
      await client.get(flowStepPath(split.id), 'flows:read'),
      split.id
    )
    if (sampleOf(step) === null) return { state: 'refused', note: changedWords }
    if (sampleOf(step) === sample) return { state: 'kept' }
  } catch (error) {
    return refused(error)
  }
  let failure: unknown = null
  try {
    await change(step, { sample })
  } catch (error) {
    failure = error
    const kind = error instanceof KlaviyoError ? error.kind : null
    // Klaviyo's no before it looked at the change.
    if (
      kind === 'write_locked' ||
      kind === 'bad_key' ||
      kind === 'missing_scope' ||
      kind === 'rate_limited'
    )
      return refused(error)
  }
  // What Klaviyo has now decides, whatever it answered.
  const after = await client
    .get(flowStepPath(step.id), 'flows:read')
    .then((body) => sampleOf(flowStepOf(body, step.id)))
    .catch(() => null)
  if (after === sample) return { state: 'kept' }
  if (
    after !== null &&
    failure instanceof KlaviyoError &&
    failure.kind === 'rejected'
  )
    return refused(failure)
  return {
    state: 'unsure',
    note: 'Klaviyo has not confirmed the change. Check the split in Klaviyo, then try again.'
  }
}
