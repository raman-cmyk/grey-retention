import 'server-only'
import { z } from 'zod'
import {
  defaultGeminiModels,
  isGeminiModel,
  type AiPurpose,
  type GeminiModel
} from '@/lib/providers/gemini-pricing'
import {
  isRewriteModel,
  type RewriteModel
} from '@/lib/providers/openai-pricing'
import {
  claudeChatModel,
  claudeDesignModel,
  claudeLabelModel,
  claudePreparationModel,
  type ClaudeModel
} from '@/lib/providers/anthropic'
import { modelRetirements } from '@/lib/providers/model-retirements'

/**
 * OPS-WATCH-001: a code default whose recorded shutdown day has come is
 * swapped for the replacement the table names (when that one is priced
 * too), so a known retirement never silently breaks a feature. A model set
 * explicitly in the environment is a deliberate choice and is kept; the
 * pipeline watch raises an alarm for it instead.
 */
export function liveModel<M extends string>(
  model: M,
  priced: (m: string) => m is M,
  today = new Date().toISOString().slice(0, 10)
): M {
  const r = modelRetirements[model as keyof typeof modelRetirements]
  if (
    r?.shutdownOn &&
    /^\d{4}-\d{2}-\d{2}$/.test(r.shutdownOn) &&
    r.shutdownOn <= today &&
    r.replacement &&
    priced(r.replacement)
  )
    return r.replacement
  return model
}

/**
 * REL-PRV: the second provider's model per purpose: only models in its
 * price table (`rewriteModels`), so every call has a known cost ceiling.
 */
export const defaultOpenAiModels: Record<AiPurpose, RewriteModel> = {
  label: 'gpt-6-luna',
  copy: 'gpt-6.1-terra',
  plan: 'gpt-6.1-terra',
  review: 'gpt-6.1-terra'
}

/** The Claude model per kind of work. */
const claudeFor = {
  design: claudeDesignModel,
  preparation: claudePreparationModel,
  chat: claudeChatModel
} as const

/** The only OpenAI address v2 calls go to (no proxies in v2). */
export const openAiBaseUrl = 'https://api.openai.com/v1'

export type AiSetup =
  | {
      ready: true
      provider: 'gemini'
      model: GeminiModel
      apiKey: string
      timeoutMs: number
    }
  | {
      ready: true
      provider: 'fake'
      model: 'fake'
      reason: 'fake_selected' | 'missing_key'
      timeoutMs: number
    }
  | {
      ready: true
      provider: 'openai'
      model: RewriteModel
      apiKey: string
      baseUrl: string
      timeoutMs: number
    }
  | {
      ready: true
      provider: 'anthropic'
      model: ClaudeModel
      apiKey: string
      timeoutMs: number
    }
  | { ready: false; provider: 'anthropic'; reason: 'setup_required' }
  | { ready: false; provider: 'gemini' | 'openai'; reason: 'unsupported_model' }

const settings = z.object({
  AI_DEFAULT_PROVIDER: z.string().trim().optional(),
  AI_V2_PROVIDER: z.string().trim().optional(),
  AI_LABEL_PROVIDER: z.string().trim().optional(),
  GEMINI_API_KEY: z.string().trim().optional(),
  GEMINI_LABEL_MODEL: z.string().trim().optional(),
  GEMINI_COPY_MODEL: z.string().trim().optional(),
  GEMINI_PLAN_MODEL: z.string().trim().optional(),
  GEMINI_REVIEW_MODEL: z.string().trim().optional(),
  GEMINI_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(5_000)
    .max(120_000)
    .catch(60_000),
  ANTHROPIC_API_KEY: z.string().trim().optional(),
  ANTHROPIC_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(5_000)
    .max(120_000)
    .catch(60_000),
  OPENAI_API_KEY: z.string().trim().optional(),
  OPENAI_LABEL_MODEL: z.string().trim().optional(),
  OPENAI_COPY_MODEL: z.string().trim().optional(),
  OPENAI_PLAN_MODEL: z.string().trim().optional(),
  OPENAI_REVIEW_MODEL: z.string().trim().optional(),
  OPENAI_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(5_000)
    .max(120_000)
    .catch(60_000)
})

/**
 * Decision D5. Reads server-only settings on every call and never exposes the
 * key. An explicit AI_DEFAULT_PROVIDER=fake always wins (tests and Claude
 * sessions force it). AI_V2_PROVIDER=openai picks the second provider
 * (REL-PRV, off by default; with OPENAI_API_KEY, else the fake). Otherwise
 * GEMINI_API_KEY, which the owner added for
 * decision D5, turns the live adapter on, and
 * without one the fake answers and callers say so. A configured model that
 * isn't in the price table fails closed instead of falling back to the fake.
 */
export function aiSetup(
  purpose: AiPurpose,
  env: NodeJS.ProcessEnv = process.env,
  /** Which Claude model answers when Claude is chosen; the design model else. */
  claude: keyof typeof claudeFor = 'design'
): AiSetup {
  const s = settings.parse({
    AI_DEFAULT_PROVIDER: env.AI_DEFAULT_PROVIDER,
    AI_V2_PROVIDER: env.AI_V2_PROVIDER,
    AI_LABEL_PROVIDER: env.AI_LABEL_PROVIDER,
    GEMINI_API_KEY: env.GEMINI_API_KEY,
    GEMINI_LABEL_MODEL: env.GEMINI_LABEL_MODEL,
    GEMINI_COPY_MODEL: env.GEMINI_COPY_MODEL,
    GEMINI_PLAN_MODEL: env.GEMINI_PLAN_MODEL,
    GEMINI_REVIEW_MODEL: env.GEMINI_REVIEW_MODEL,
    GEMINI_TIMEOUT_MS: env.GEMINI_TIMEOUT_MS,
    ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY,
    ANTHROPIC_TIMEOUT_MS: env.ANTHROPIC_TIMEOUT_MS,
    OPENAI_API_KEY: env.OPENAI_API_KEY,
    OPENAI_LABEL_MODEL: env.OPENAI_LABEL_MODEL,
    OPENAI_COPY_MODEL: env.OPENAI_COPY_MODEL,
    OPENAI_PLAN_MODEL: env.OPENAI_PLAN_MODEL,
    OPENAI_REVIEW_MODEL: env.OPENAI_REVIEW_MODEL,
    OPENAI_TIMEOUT_MS: env.OPENAI_TIMEOUT_MS
  })
  if (s.AI_DEFAULT_PROVIDER?.toLowerCase() === 'fake')
    return {
      ready: true,
      provider: 'fake',
      model: 'fake',
      reason: 'fake_selected',
      timeoutMs: s.GEMINI_TIMEOUT_MS
    }
  // ADM-EMAIL-CATALOG-002 (owner, 20 Dec 2026): labelling runs on Claude
  // Haiku whenever an Anthropic key is set. AI_LABEL_PROVIDER=gemini keeps
  // the earlier labelling. A caller that pins a provider with AI_V2_PROVIDER
  // (the reference clone jobs do, per job) keeps that provider.
  if (
    purpose === 'label' &&
    s.ANTHROPIC_API_KEY &&
    !s.AI_V2_PROVIDER &&
    s.AI_LABEL_PROVIDER?.toLowerCase() !== 'gemini'
  )
    return {
      ready: true,
      provider: 'anthropic',
      model: claudeLabelModel,
      apiKey: s.ANTHROPIC_API_KEY,
      timeoutMs: s.ANTHROPIC_TIMEOUT_MS
    }
  if (s.AI_V2_PROVIDER?.toLowerCase() === 'anthropic') {
    const apiKey = s.ANTHROPIC_API_KEY
    return apiKey
      ? {
          ready: true,
          provider: 'anthropic',
          model: claudeFor[claude],
          apiKey,
          timeoutMs: s.ANTHROPIC_TIMEOUT_MS
        }
      : { ready: false, provider: 'anthropic', reason: 'setup_required' }
  }
  // REL-PRV: the second provider only when chosen by its own new switch
  // (AI_V2_PROVIDER=openai). An OpenAI key alone (the older email rewriting
  // uses one) or a value of AI_DEFAULT_PROVIDER left from older work never
  // turns it on.
  if (s.AI_V2_PROVIDER?.toLowerCase() === 'openai') {
    if (!s.OPENAI_API_KEY)
      return {
        ready: true,
        provider: 'fake',
        model: 'fake',
        reason: 'missing_key',
        timeoutMs: s.OPENAI_TIMEOUT_MS
      }
    const configuredOpenAi = {
      label: s.OPENAI_LABEL_MODEL,
      copy: s.OPENAI_COPY_MODEL,
      plan: s.OPENAI_PLAN_MODEL,
      review: s.OPENAI_REVIEW_MODEL
    }[purpose]
    const model = configuredOpenAi || defaultOpenAiModels[purpose]
    if (!isRewriteModel(model))
      return { ready: false, provider: 'openai', reason: 'unsupported_model' }
    return {
      ready: true,
      provider: 'openai',
      model: configuredOpenAi ? model : liveModel(model, isRewriteModel),
      apiKey: s.OPENAI_API_KEY,
      baseUrl: openAiBaseUrl,
      timeoutMs: s.OPENAI_TIMEOUT_MS
    }
  }
  // Only the dedicated key turns Gemini on (the older GOOGLE_GENERATIVE_AI_KEY
  // may be left over from earlier work and must not start spending).
  const apiKey = s.GEMINI_API_KEY
  if (!apiKey)
    return {
      ready: true,
      provider: 'fake',
      model: 'fake',
      reason: 'missing_key',
      timeoutMs: s.GEMINI_TIMEOUT_MS
    }
  const configured = {
    label: s.GEMINI_LABEL_MODEL,
    copy: s.GEMINI_COPY_MODEL,
    plan: s.GEMINI_PLAN_MODEL,
    review: s.GEMINI_REVIEW_MODEL
  }[purpose]
  const model = configured || defaultGeminiModels[purpose]
  if (!isGeminiModel(model))
    return { ready: false, provider: 'gemini', reason: 'unsupported_model' }
  return {
    ready: true,
    provider: 'gemini',
    model: configured ? model : liveModel(model, isGeminiModel),
    apiKey,
    timeoutMs: s.GEMINI_TIMEOUT_MS
  }
}

/**
 * Whether this purpose's provider takes pictures (REL-PRV: the second
 * provider's adapter sends text only). Gemini and Claude accept pictures. Callers that would send pictures
 * leave them out when it does not.
 */
export const aiTakesPictures = (
  purpose: AiPurpose,
  env: NodeJS.ProcessEnv = process.env
) => {
  const setup = aiSetup(purpose, env)
  return (
    setup.ready &&
    (setup.provider === 'gemini' || setup.provider === 'anthropic')
  )
}

/**
 * The environment with every provider's call capped at `ms` (REL-PRV:
 * Gemini's and the second provider's timeouts both). The timeout the
 * setup really uses (it ignores a value it cannot take) is read back, so
 * the cap always holds.
 */
export function cappedAiEnv(
  purpose: AiPurpose,
  env: NodeJS.ProcessEnv,
  ms: number
): NodeJS.ProcessEnv {
  const setup = aiSetup(purpose, env)
  // The setup takes 5 s at least; a smaller cap would be ignored.
  const cap = Math.max(ms, 5_000)
  const used = String(
    Math.min('timeoutMs' in setup ? setup.timeoutMs : cap, cap)
  )
  return {
    ...env,
    GEMINI_TIMEOUT_MS: used,
    OPENAI_TIMEOUT_MS: used,
    ANTHROPIC_TIMEOUT_MS: used
  }
}

/** Safe to render: no key material. `live` false means the fake answers. */
export function aiAvailability(
  purpose: AiPurpose,
  env: NodeJS.ProcessEnv = process.env
) {
  const setup = aiSetup(purpose, env)
  if (!setup.ready)
    return {
      live: false as const,
      provider: setup.provider,
      model: null,
      reason: setup.reason
    }
  return setup.provider !== 'fake'
    ? {
        live: true as const,
        provider: setup.provider,
        model: setup.model,
        reason: null
      }
    : {
        live: false as const,
        provider: 'fake' as const,
        model: null,
        reason: setup.reason
      }
}
