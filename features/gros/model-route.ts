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
/**
 * GROS-SMART-001: advice about his own store in everyday words ("what should
 * I send next?", "how are sales?", "who are my best customers?"). Finding a
 * button in the app is not advice.
 */
const advice =
  /\b(what|which|when|who|how|should|suggest|recommend|advise|ideas?|help)\b.*\b(send(ing)?|sent|sales?|sell(ing)?|sold|customers?|buyers?|worked|working|best|worst|doing|improve|grow|focus)\b|\b(sales?|orders?) (are |is |look |was |were )?(slow|low|down|bad|weak|dead)\b/i
const appHelp =
  /\b(where|how) (do|can|to|should) ?i? (add|change|connect|reconnect|turn|set|upload|delete|remove|find|see|open|invite|edit|cancel|pull)\b/i
/** A short message that continues the last question instead of starting one. */
const followUp =
  /^(and|also|but|so|then|what about|how about|only|just|same|compare|versus|vs|why|which|who|when|show|more|break|split|by)\b|\?\s*$/i
/** Tools whose results are real account evidence that needs careful reading. */
const evidenceTools = new Set<ToolObservation['tool']['name']>([
  'analytics',
  'metrics',
  'campaign_detail',
  'flow_detail',
  'form_detail',
  'klaviyo_read',
  'file_query',
  'sent_emails',
  'flow_results',
  'customers'
])
const hasEvidence = (observations: readonly ToolObservation[] = []) =>
  observations.some(
    (o) =>
      evidenceTools.has(o.tool.name) &&
      !(
        o.data &&
        typeof o.data === 'object' &&
        'error' in (o.data as Record<string, unknown>)
      )
  )

export function chatTier(input: {
  question: string
  campaignContext?: string
  observations: ToolObservation[]
  /** What the last turns of this chat read, for a follow-up to it. */
  priorEvidence?: ToolObservation[]
  hasTable?: boolean
}): ChatTier {
  if (analysis.test(input.question) || strategy.test(input.question))
    return 'deep'
  if (input.campaignContext && planningContext.test(input.campaignContext))
    return 'deep'
  // GROS-ASK-001: what the owner wants to send must be understood first time.
  if (isSendChat(input.campaignContext)) return 'deep'
  if (input.hasTable) return 'deep'
  if (hasEvidence(input.observations)) return 'deep'
  if (advice.test(input.question) && !appHelp.test(input.question))
    return 'deep'
  if (
    input.question.length <= 160 &&
    followUp.test(input.question.trim()) &&
    !appHelp.test(input.question) &&
    hasEvidence(input.priorEvidence)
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
