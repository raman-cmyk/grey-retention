import 'server-only'
import {
  runAgent,
  type AgentDefinition,
  type AiCall
} from '@/features/agents/runtime'
import { aiSetup } from '@/features/ai/setup'
import {
  geminiModels,
  geminiEstimateMicro
} from '@/lib/providers/gemini-pricing'
import { geminiRequestBody, geminiOutputTokens } from '@/lib/providers/gemini'
/** Build the real registered prompt through the same resolver/memory path, without dispatch, ledger changes or run-log entries. */
export async function estimateCloneAgent<I, O>(
  definition: AgentDefinition<I, O>,
  input: I,
  context: Omit<Parameters<typeof runAgent>[2], 'ai' | 'log'>
) {
  let call: Parameters<AiCall>[0] | undefined
  await runAgent(definition, input, {
    ...context,
    ai: async (c) => {
      call = c
      return { ok: false, code: 'cap_reached' }
    },
    log: { record: async () => 'preflight' }
  })
  if (!call) throw Error('clone_estimate_request_missing')
  const setup = aiSetup(call.purpose, {
    ...process.env,
    AI_V2_PROVIDER: 'gemini'
  })
  if (
    !setup.ready ||
    setup.provider !== 'gemini' ||
    !(setup.model in geminiModels)
  )
    throw Error('clone_estimate_requires_gemini')
  const model = setup.model as keyof typeof geminiModels,
    request = { ...call.request, model, timeoutMs: 240000 },
    body = geminiRequestBody({ ...request, images: [] }),
    images = request.images?.length ?? 0
  return {
    model,
    textBytes: Buffer.byteLength(body),
    images,
    estimateMicro: geminiEstimateMicro(
      model,
      body,
      geminiOutputTokens(request),
      images
    )
  }
}
