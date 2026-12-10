import 'server-only'
import { aiSetup } from '@/features/ai/setup'
import type { AiCall } from '@/features/agents/runtime'
import type { AiPurpose } from '@/lib/providers/gemini-pricing'
export { replicaRepairNeedsVisuals } from './section-fidelity'

/** A saved HTML candidate can be corrected by the existing text adapter.
 * Initial composition still requires the reference's visual inputs. */
export function replicaProviderEnv(
  purpose: AiPurpose,
  correction: boolean,
  env: NodeJS.ProcessEnv = process.env
) {
  if (!correction) return env
  const alternative = { ...env, AI_V2_PROVIDER: 'openai' }
  const setup = aiSetup(purpose, alternative)
  return setup.ready && setup.provider === 'openai' ? alternative : env
}

/** Never remove pictures from an initial visual build. On a text-only
 * correction the candidate already contains the saved composition. */
export function replicaProviderCall(
  call: Parameters<AiCall>[0],
  correction: boolean,
  provider: string
): Parameters<AiCall>[0] {
  return correction && provider === 'openai'
    ? { ...call, request: { ...call.request, images: undefined } }
    : call
}
