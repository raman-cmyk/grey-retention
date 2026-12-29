import { isSendChat } from '@/features/campaign-workspace/send-brief'
import type { ToolObservation } from './agent-contract'

/**
 * GROS-CHAT-014 (owner, 21 Dec 2026): keep everyday chat on the cheap copy
 * model and send only the work it does poorly to Claude Sonnet: account
 * analysis, audits, strategy, segments, flows and multi-email plans.
 * `GROS_DEEP_CHAT=off` keeps every turn on the cheap model.
 */
export type ChatTier = 'fast' | 'deep'

const analysis =
  /\b(why|analy[sz]e|analysis|compar(e|ed|ing|ison)|trends?|ltv|clv|lifetime value|cohorts?|churn|attribut\w*|forecast\w*|benchmark\w*|diagnos\w*|dropp(ed|ing)|declin\w*|perform\w*|revenue|conversion|open rates?|click rates?|metrics?|insights?|kpis?)\b/i
const strategy =
  /\b(audit\w*|strateg\w*|segment\w*|flows?|automation|calendar|month(ly)? plan|plan (my|the|a|our|next)|sequence|launch plan|roadmap|prioriti[sz]e)\b/i
const planningContext = /\b(plan campaigns for|campaign sequence)\b/i
/** Tools whose results are real account evidence that needs careful reading. */
const evidenceTools = new Set<ToolObservation['tool']['name']>([
  'analytics',
  'metrics',
  'campaign_detail',
  'flow_detail',
  'form_detail',
  'klaviyo_read',
  'file_query'
])

export function chatTier(input: {
  question: string
  campaignContext?: string
  observations: ToolObservation[]
  hasTable?: boolean
}): ChatTier {
  if (analysis.test(input.question) || strategy.test(input.question))
    return 'deep'
  if (input.campaignContext && planningContext.test(input.campaignContext))
    return 'deep'
  // GROS-ASK-001: what the owner wants to send must be understood first time.
  if (isSendChat(input.campaignContext)) return 'deep'
  if (input.hasTable) return 'deep'
  if (
    input.observations.some(
      (o) =>
        evidenceTools.has(o.tool.name) &&
        !(
          o.data &&
          typeof o.data === 'object' &&
          'error' in (o.data as Record<string, unknown>)
        )
    )
  )
    return 'deep'
  return 'fast'
}

/** Server settings for the deep tier, or null when it is off or unavailable. */
export function deepChatEnv(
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
