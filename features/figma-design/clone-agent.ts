import 'server-only'
import { createHash } from 'node:crypto'
import { runAgent } from '@/features/agents/runtime'
import type { CloneAsk } from './clone-generation'

/** Adapter chosen by the trusted job runner; no prompt/model/credential input from the browser. */
export function cloneAgentAdapter(
  context: Parameters<typeof runAgent>[2]
): CloneAsk {
  return async (definition, input, key) => {
    const callerKey =
      'figma-clone:' +
      createHash('sha256')
        .update(context.callerKey + ':' + key)
        .digest('hex')
    const result = await runAgent(definition, input, { ...context, callerKey })
    if (!result.ok) throw Error('clone_agent_unresolved:' + result.code)
    if (result.provider === 'fake')
      throw Error('clone_live_generation_requires_real_provider')
    return result.output
  }
}
