import 'server-only'
import {
  runAgent,
  type AgentDefinition,
  type AiCall
} from '@/features/agents/runtime'
import { aiSetup } from '@/features/ai/setup'
import type { CloneDesignProvider } from './clone-design-provider'
import { runAi } from '@/features/ai/run'
/** The real adapter computes its exact reservation against a rejecting in-memory ledger. No provider dispatch, held spend or persistent run log is possible. */
export async function estimateCloneAgent<I, O>(
  definition: AgentDefinition<I, O>,
  input: I,
  context: Omit<Parameters<typeof runAgent>[2], 'ai' | 'log'>,
  provider: CloneDesignProvider | 'openai' = 'gemini',
  claudePreparation?: true,
  transport?: (request: Parameters<AiCall>[0]) => Parameters<AiCall>[0]
) {
  let call: Parameters<AiCall>[0] | undefined, estimateMicro: number | undefined
  await runAgent(definition, input, {
    ...context,
    ai: async (c) => {
      call = transport ? transport(c) : c
      return runAi(call, {
        ledger: {
          reserve: async (reservation) => {
            estimateMicro = reservation.estimateMicro
            return { ok: false, code: 'cap_reached' }
          },
          settle: async () => {
            throw Error('clone_preflight_settlement_forbidden')
          }
        },
        env: { ...process.env, AI_V2_PROVIDER: provider },
        claudePreparation,
        ...(provider === 'openai' ? { openAiVision: true as const } : {}),
        fetch: async () => {
          throw Error('clone_preflight_network_forbidden')
        }
      })
    },
    log: { record: async () => 'preflight' }
  })
  if (!call || estimateMicro === undefined)
    throw Error('clone_estimate_request_rejected')
  const setup = aiSetup(
    call.purpose,
    {
      ...process.env,
      AI_V2_PROVIDER: provider
    },
    claudePreparation ? 'preparation' : 'design'
  )
  if (!setup.ready || setup.provider !== provider)
    throw Error('clone_estimate_requires_configured_provider')
  return {
    model: setup.model,
    promptBytes:
      Buffer.byteLength(call.request.system) +
      Buffer.byteLength(call.request.user) +
      Buffer.byteLength(call.request.claudeSharedContext?.text ?? ''),
    images:
      (call.request.images?.length ?? 0) +
      (call.request.claudeSharedContext?.images.length ?? 0),
    estimateMicro
  }
}
