import type { AgentDefinition, AiCall, RunLog } from '@/features/agents/runtime'
import { runAgent } from '@/features/agents/runtime'
import type { MemoryStore } from '@/features/agents/memory'

/** Every agent answer gets this many tries (AGENT_MAP.md loops, D16). */
export const agentTries = 3

export type AgentCtx = {
  tenantId: string
  industry: string | null
  /** What the call is for; also the fallback subject. */
  callerKey: string
  memory: MemoryStore
  log: RunLog
  ai: AiCall
  now?: string
  /**
   * REL-AI part 2b: false when one more model call would not fit in the
   * step's time. A later try then waits for the next claim (`paused`).
   */
  fits?: () => boolean
}

/**
 * Where a `tryAgent` stopped for time (REL-AI part 2b): the next claim goes
 * on from here, with the same problems, so no try is paid twice.
 */
export type TriesSoFar = {
  tries: number
  problems: string[]
  reasonCode: 'answer_invalid' | 'check_failed'
}

export type TryResult<O> =
  | { ok: true; output: O; tries: number; runId: string }
  | {
      ok: false
      /** `agent_failed`: refused (cap, provider), never retried. */
      reasonCode: 'agent_failed' | 'answer_invalid' | 'check_failed'
      tries: number
      runId?: string
      problems: string[]
      /**
       * Stopped for time before a later try (`AgentCtx.fits`): not a
       * failure. Pass `{ tries, problems, reasonCode }` back as `from`.
       */
      paused?: true
    }

/**
 * Runs an agent until code's check passes: up to `agentTries` answers, each
 * retry told the exact problems with the last one. A refused call is not
 * retried (a cap or a provider stop does not change in a second). `from`
 * goes on from tries an earlier claim made (REL-AI part 2b).
 */
export async function tryAgent<T, O>(
  def: AgentDefinition<T, O>,
  task: (problems: string[]) => T,
  check: (output: O) => string[],
  ctx: AgentCtx,
  from?: TriesSoFar
): Promise<TryResult<O>> {
  let problems: string[] = from?.problems ?? []
  let runId: string | undefined
  let reasonCode: 'answer_invalid' | 'check_failed' =
    from?.reasonCode ?? 'check_failed'
  const first = Math.min(Math.max(from?.tries ?? 0, 0), agentTries) + 1
  for (let tries = first; tries <= agentTries; tries++) {
    // The caller checks time before the first try of a claim.
    if (tries > first && ctx.fits && !ctx.fits())
      return {
        ok: false,
        reasonCode,
        tries: tries - 1,
        runId,
        problems,
        paused: true
      }
    const result = await runAgent(def, task(problems), ctx)
    runId = result.runId
    if (!result.ok) {
      if (result.code !== 'invalid_output')
        return { ok: false, reasonCode: 'agent_failed', tries, runId, problems }
      reasonCode = 'answer_invalid'
      problems = ['The answer did not match the required JSON shape.']
      continue
    }
    problems = check(result.output)
    if (!problems.length)
      return { ok: true, output: result.output, tries, runId: result.runId }
    reasonCode = 'check_failed'
  }
  return { ok: false, reasonCode, tries: agentTries, runId, problems }
}

/** Fixed words for a failed agent, by reason (never client data). */
export const failedWords: Record<
  'agent_failed' | 'answer_invalid' | 'check_failed',
  string
> = {
  agent_failed:
    'could not answer (AI unavailable or your GROS credits ran out)',
  answer_invalid: 'kept answering in the wrong shape',
  check_failed: 'kept failing the facts check'
}
