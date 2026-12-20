import 'server-only'
import { aiSetup } from '@/features/ai/setup'
import type { Tier, TierModel } from './prompts-screen'

const tiers: Tier[] = ['label', 'copy', 'plan', 'review']

/**
 * ADM-PROMPTS: the model each tier runs on now, from the same settings
 * the agents read (never the keys), and the Vercel setting that changes it.
 */
export function tierModels(env: NodeJS.ProcessEnv = process.env): TierModel[] {
  const openai = env.AI_V2_PROVIDER?.trim().toLowerCase() === 'openai'
  return tiers.map((tier) => {
    const s = aiSetup(tier, env)
    const setting =
      s.provider === 'anthropic' && tier === 'label'
        ? 'AI_LABEL_PROVIDER'
        : `${openai ? 'OPENAI' : 'GEMINI'}_${tier.toUpperCase()}_MODEL`
    if (!s.ready)
      return {
        tier,
        provider: s.provider,
        model: 'Not in the price list',
        setting,
        ready: false
      }
    return { tier, provider: s.provider, model: s.model, setting, ready: true }
  })
}
