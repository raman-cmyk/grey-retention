import 'server-only'
import type { AiCall } from '@/features/agents/runtime'
import { logger } from '@/lib/logger'
import type { BudgetLedger } from './budget-ledger'
import { runAi, type AiRunResult } from './run'

/**
 * GROS-SMART-012 (owner, 30 Dec 2026: every GROS "needs to be super duper
 * smart"). Every chat with the owner goes through here: Claude reads the
 * message and thinks before it answers, an answer that cannot be used is
 * sent back once with what was wrong, and the cheap copy model is the
 * backup when Claude does not answer. This replaces sorting messages by
 * their words (GROS-CHAT-014), which gave a short question a weak answer.
 */

/** Server settings for Claude, or null when it is off or unavailable. */
export function claudeChatEnv(
  env: NodeJS.ProcessEnv = process.env
): NodeJS.ProcessEnv | null {
  if (
    env.GROS_DEEP_CHAT?.trim().toLowerCase() === 'off' ||
    env.AI_DEFAULT_PROVIDER?.trim().toLowerCase() === 'fake' ||
    !env.ANTHROPIC_API_KEY?.trim()
  )
    return null
  return { ...env, AI_V2_PROVIDER: 'anthropic' }
}

/** Gemini refuses a larger schema in its strict setting (http 400). */
const strictSchemaChars = 6_000
/** Time kept for the backup when Claude is slow. */
const backupMs = 15_000
/** A second try needs at least this long before the backup's time. */
const retryMs = 15_000

export type ChatOptions = {
  ledger: BudgetLedger
  /** The whole time for this answer, second try and backup included. */
  timeoutMs: number
  /** What is wrong with an answer, for the second try; null when it is fine. */
  check?: (content: unknown) => string | null
  env?: NodeJS.ProcessEnv
  /** Doubles for tests: the Claude call and the backup. */
  ai?: AiCall
  backup?: AiCall
  now?: () => number
}

/** One answer of GROS in a chat. Same result as `runAi`. */
export async function chatAi(
  call: Parameters<AiCall>[0],
  options: ChatOptions
): Promise<AiRunResult> {
  const now = options.now ?? Date.now
  const until = now() + options.timeoutMs
  const left = () => until - now()
  const env = options.env ?? process.env
  const claudeEnv = claudeChatEnv(env)
  const claude: ((c: typeof call, ms: number) => Promise<AiRunResult>) | null =
    options.ai
      ? (c) => options.ai!(c)
      : claudeEnv
        ? (c, timeoutMs) =>
            runAi(c, {
              ledger: options.ledger,
              env: claudeEnv,
              claudeChat: true,
              timeoutMs
            })
        : null
  const wrong = (r: AiRunResult) =>
    r.ok
      ? (options.check?.(r.content) ?? null)
      : r.code === 'invalid_output'
        ? 'it was not one JSON value'
        : null
  const askedAgain = (problem: string) =>
    `${call.request.user}\n\nYour last answer to this could not be used: ${problem}. Answer again, complete, as one JSON value that matches the schema exactly.`
  const backup = (user = call.request.user): Promise<AiRunResult> => {
    const definition = call.request.schema?.definition
    const c: typeof call = {
      ...call,
      request: {
        ...call.request,
        user,
        // The backup is there to be quick.
        reasoningEffort: 'low',
        ...(definition && JSON.stringify(definition).length > strictSchemaChars
          ? { schemaInPrompt: true as const }
          : {})
      }
    }
    // A server set to Claude for designs still gets the cheap model here.
    const cheap =
      env.AI_V2_PROVIDER?.trim().toLowerCase() === 'anthropic' &&
      env.GEMINI_API_KEY?.trim()
        ? { ...env, AI_V2_PROVIDER: undefined }
        : env
    return options.backup
      ? options.backup(c)
      : runAi(c, {
          ledger: options.ledger,
          env: cheap,
          timeoutMs: Math.min(60_000, Math.max(5_000, Math.floor(left())))
        })
  }
  if (!claude) {
    const first = await backup()
    const problem = wrong(first)
    if (
      (first.ok && !problem) ||
      (!first.ok && first.code === 'cap_reached') ||
      left() < retryMs
    )
      return first
    return backup(problem ? askedAgain(problem) : undefined)
  }

  const request = { ...call.request, cacheSystem: true as const }
  const time = () =>
    Math.min(60_000, Math.max(5_000, Math.floor(left() - backupMs)))
  let result = await claude({ ...call, request }, time())
  let problem = wrong(result)
  if (problem && left() >= backupMs + retryMs) {
    result = await claude(
      {
        ...call,
        request: {
          ...request,
          user: askedAgain(problem)
        }
      },
      time()
    )
    problem = wrong(result)
  }
  if (result.ok && !problem) return result
  logger.warn('gros.chat_backup', {
    agent: call.promptKey ?? call.callerKey.split(':')[0],
    code: result.ok ? 'odd_answer' : result.code
  })
  // Too little time for a backup: say what happened.
  if (left() < 5_000) return result
  // The backup costs far less, so it can still fit an almost used-up
  // allowance. The ledger checks it like every other call.
  const answer = await backup()
  // Without a second provider the stand-in answers: never show that as real.
  return answer.ok && answer.provider === 'fake' ? result : answer
}
