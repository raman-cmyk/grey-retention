import { configuredPrompt } from '@/features/prompts/configured'
import { promptBase, type PromptReader } from '@/features/prompts/resolve'
import 'server-only'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  AiProviderError,
  type AiFailureKind,
  type AiProvider,
  type AiProviderRequest,
  type AiProviderResponse
} from '@/lib/providers/contracts'
import {
  AnthropicMessagesProvider,
  anthropicCostMicro,
  anthropicEstimateMicro,
  anthropicRequestBody
} from '@/lib/providers/anthropic'
import { FakeAiProvider } from '@/lib/providers/fake'
import {
  GeminiProvider,
  geminiOutputTokens,
  geminiRequestBody
} from '@/lib/providers/gemini'
import {
  geminiCostMicro,
  geminiEstimateMicro,
  geminiContextLimit,
  estimatedGeminiInputTokens,
  geminiPriceVersion,
  type AiPurpose
} from '@/lib/providers/gemini-pricing'
import {
  OpenAiResponsesProvider,
  responsesRequestBody
} from '@/lib/providers/openai'
import {
  costMicro as openAiCostMicro,
  estimateMicro as openAiEstimateMicro,
  maxRequestBytes as openAiMaxRequestBytes,
  protocolOverheadTokens as openAiProtocolOverhead
} from '@/lib/providers/openai-pricing'
import { aiSetup, type AiSetup } from './setup'
import { openAiVisionAllowance } from '@/lib/providers/openai-vision'
import type {
  AiBudgetGroup,
  AiUsageReport,
  BudgetFeature,
  BudgetLedger
} from './budget-ledger'

const purposeFeature: Record<AiPurpose, BudgetFeature> = {
  label: 'learning',
  copy: 'copy',
  plan: 'playbook',
  review: 'learning'
}

export type AiCallAccounting = AiUsageReport & {
  reservationId: string
  /** Amount counted against the budget; unknown calls retain their ceiling. */
  budgetCostMicro: number
  settled: boolean
}

export type AiRunResult =
  | {
      ok: true
      content: unknown
      provider: 'gemini' | 'openai' | 'anthropic' | 'fake'
      model: string
      costMicro: number
      inputTokens: number
      outputTokens: number
      settled: boolean
      /** Exact template/edit used by a direct AI call, when registered. */
      promptVersion?: string
      accounting?: AiCallAccounting
    }
  | {
      ok: false
      code:
        | AiFailureKind
        | 'cap_reached'
        | 'ledger_unavailable'
        | 'unsupported_model'
      retryAfterSeconds?: number
      diagnostic?: string
      /** Billing evidence from a dispatched call; unknown keeps its hold. */
      billing?: AiProviderError['billing']
      provider?: 'gemini' | 'openai' | 'anthropic'
      model?: string
      /** Measured cost only, never the held estimate. */
      costMicro?: number
      /** Conservative exposure still held against the allowance. */
      reservedMicro?: number
      settled?: boolean
      /** Present only after a metered provider dispatch. */
      accounting?: AiCallAccounting
    }

/** Most pictures one call may carry. */
export const maxImages = 8

const runInput = z.object({
  tenantId: z.uuid().nullable(),
  callerKey: z.string().trim().min(1).max(120),
  promptKey: z.string().trim().min(1).max(120).optional(),
  promptVersion: z.string().trim().min(1).max(200).optional(),
  purpose: z.enum(['label', 'copy', 'plan', 'review']),
  budgetGroup: z
    .object({ kind: z.literal('reference-email'), id: z.uuid() })
    .strict()
    .optional(),
  maxOutputTokens: z.number().int().min(1).max(65_536),
  images: z
    .array(
      z.object({
        mediaType: z.enum([
          'image/jpeg',
          'image/png',
          'image/webp',
          'application/pdf'
        ]),
        estimatedPages: z.number().int().min(1).max(20).optional(),
        // About 3 MB of picture per image; base64 only.
        base64: z
          .string()
          .min(16)
          .max(4_000_000)
          .regex(/^[A-Za-z0-9+/]+={0,2}$/)
      })
    )
    .max(maxImages)
    .optional()
})

/**
 * The one entry point for v2 AI calls (labelling and copy). It picks the
 * provider from server settings, reserves the request's upper-bound cost
 * against the client's allowance before anything is sent, and settles the
 * real cost afterwards, exactly once. Over the cap, nothing is sent.
 *
 * Every call is its own metered reservation (`ai:<purpose>:<callerKey>:<uuid>`),
 * so a retry is always charged and can never reuse a settled reservation.
 * Callers make their work idempotent by storing the result before marking
 * their job done. The caller must already have authorised the tenant.
 *
 * `tenantId: null` is platform work that belongs to no client (labelling
 * competitor emails in the Inspiration inbox); it is metered against the
 * platform's own daily cap instead of a client's package.
 */
export async function runAi(
  input: {
    /** The client workspace, or null for platform work. */
    tenantId: string | null
    /** What the call is for, e.g. `section:<id>`; never a raw job id. */
    callerKey: string
    /** Stable library identity when the agent runtime already resolved it. */
    promptKey?: string
    promptVersion?: string
    purpose: AiPurpose
    budgetGroup?: AiBudgetGroup
    request: Omit<AiProviderRequest, 'model' | 'timeoutMs'>
  },
  deps: {
    ledger: BudgetLedger
    env?: NodeJS.ProcessEnv
    fetch?: typeof fetch
    fake?: AiProvider
    /** Server-owned long-running jobs may opt in to at most four minutes.
     * Ordinary callers retain the provider's configured timeout. */
    timeoutMs?: number
    /** Fixed server workflows can opt in; ordinary callers retain text-only behavior. */
    openAiVision?: true
    /** Use the priced Claude model for mapping and copy preparation. */
    claudePreparation?: true
    /** GROS-SMART-012: use the Claude model that talks with the owner. */
    claudeChat?: true
    /** Override reader for isolated tests; production uses the service cache. */
    prompts?: PromptReader
  }
): Promise<AiRunResult> {
  const startedAt = Date.now()
  const valid = runInput.safeParse({
    tenantId: input.tenantId,
    callerKey: input.callerKey,
    promptKey: input.promptKey ?? input.request.prompt?.key,
    promptVersion: input.promptVersion,
    purpose: input.purpose,
    budgetGroup: input.budgetGroup,
    maxOutputTokens: input.request.maxOutputTokens,
    images: [
      ...(input.request.claudeSharedContext?.images ?? []),
      ...(input.request.images ?? [])
    ]
  })
  if (!valid.success) return { ok: false, code: 'rejected_request' }
  const deadline = z
    .number()
    .int()
    .min(5_000)
    .max(240_000)
    .optional()
    .safeParse(deps.timeoutMs)
  if (!deadline.success) return { ok: false, code: 'rejected_request' }
  const setup = aiSetup(
    input.purpose,
    deps.env,
    deps.claudeChat ? 'chat' : deps.claudePreparation ? 'preparation' : 'design'
  )
  if (!setup.ready) return { ok: false, code: setup.reason }
  const request: AiProviderRequest = {
    ...input.request,
    model: setup.model,
    timeoutMs: deadline.data ?? setup.timeoutMs
  }
  if (setup.provider === 'fake') {
    const response = await (deps.fake ?? new FakeAiProvider()).generate(request)
    return {
      ok: true,
      content: response.content,
      provider: 'fake',
      model: 'fake',
      costMicro: 0,
      inputTokens: response.inputTokens,
      outputTokens: response.outputTokens,
      settled: true
    }
  }
  let promptVersion = valid.data.promptVersion
  if (request.prompt) {
    const resolved = await configuredPrompt(
      request.prompt,
      promptBase(request),
      deps.prompts
    )
    request.system = resolved.instructions
    promptVersion = resolved.version
  }
  let visionTokens = 0
  if (
    setup.provider === 'openai' &&
    request.images?.length &&
    deps.openAiVision
  ) {
    if (setup.model !== 'gpt-6.1-terra')
      return {
        ok: false,
        code: 'rejected_request',
        diagnostic: 'vision_model_unsupported'
      }
    try {
      visionTokens = await openAiVisionAllowance(request.images)
    } catch (error) {
      if (error instanceof AiProviderError)
        return {
          ok: false,
          code: error.kind,
          diagnostic: error.details.diagnostic
        }
      throw error
    }
  }
  const live = liveProvider(setup, request, deps.fetch, startedAt, visionTokens)
  let body: string
  let estimate: number
  try {
    body = live.body()
    estimate = live.estimate(body)
  } catch (error) {
    if (error instanceof AiProviderError)
      return {
        ok: false,
        code: error.kind,
        diagnostic: error.details.diagnostic
      }
    throw error
  }
  const reservation = await deps.ledger.reserve({
    tenantId: input.tenantId,
    operationId: `ai:${input.purpose}:${valid.data.callerKey}:${randomUUID()}`,
    feature: purposeFeature[input.purpose],
    estimateMicro: estimate,
    ...(valid.data.budgetGroup ? { budgetGroup: valid.data.budgetGroup } : {})
  })
  if (!reservation.ok) return { ok: false, code: reservation.code }
  const provider = live.provider()
  let outcome:
    | { ok: true; response: AiProviderResponse; cost: number }
    | {
        ok: false
        error: AiProviderError
        billing: AiProviderError['billing']
        cost: number | null
      }
  try {
    const response = await provider.generate(live.request)
    outcome = {
      ok: true,
      response,
      cost: live.cost(response)
    }
  } catch (error) {
    const failure =
      error instanceof AiProviderError
        ? error
        : new AiProviderError('unavailable', 'unknown', {
            diagnostic: 'unexpected_error'
          })
    // No usage is not zero usage. An uncertain result keeps the reservation
    // open until evidence permits reconciliation; an estimate is never actual.
    const billing =
      failure.billing === 'usage' && !failure.details.usage
        ? 'unknown'
        : failure.billing
    outcome = {
      ok: false,
      error: failure,
      billing,
      cost:
        billing === 'none'
          ? 0
          : billing === 'usage' && failure.details.usage
            ? live.cost(failure.details.usage)
            : null
    }
  }
  const usage = outcome.ok
    ? outcome.response
    : outcome.billing === 'usage'
      ? outcome.error.details.usage
      : undefined
  const billing = outcome.ok ? 'usage' : outcome.billing
  const report: AiUsageReport = {
    version: 1,
    agent:
      valid.data.promptKey ??
      (valid.data.callerKey.split(':')[0] || 'unregistered'),
    ...(promptVersion ? { promptVersion } : {}),
    provider: setup.provider,
    model: setup.model,
    ...(outcome.ok && outcome.response.model
      ? { responseModel: outcome.response.model.slice(0, 200) }
      : {}),
    ...(outcome.ok && outcome.response.providerResponseId
      ? {
          providerResponseId: outcome.response.providerResponseId.slice(0, 200)
        }
      : {}),
    billing,
    reportedCostMicro: outcome.cost,
    ...(usage
      ? {
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          ...(usage.cachedInputTokens !== undefined
            ? { cachedInputTokens: usage.cachedInputTokens }
            : {}),
          ...(usage.cacheWriteInputTokens !== undefined
            ? { cacheWriteInputTokens: usage.cacheWriteInputTokens }
            : {})
        }
      : {}),
    outcome: outcome.ok ? 'ok' : 'failed',
    priceVersion: live.priceVersion
  }
  // Keep unobserved usage as an open hold. Known usage and unbilled
  // rejections retain the reporting wrapper's atomic reconciliation.
  const budgetCostMicro = outcome.cost ?? estimate
  let settled = false
  if (outcome.cost !== null) {
    try {
      await deps.ledger.settle({
        tenantId: input.tenantId,
        reservationId: reservation.reservationId,
        actualMicro: outcome.cost,
        ...(valid.data.budgetGroup
          ? { budgetGroup: valid.data.budgetGroup }
          : {}),
        report
      })
      settled = true
    } catch {
      // Every applicable cap continues counting the original reservation.
    }
  }
  const accounting: AiCallAccounting = {
    ...report,
    reservationId: reservation.reservationId,
    budgetCostMicro,
    settled
  }
  if (!outcome.ok)
    return {
      ok: false,
      code: outcome.error.kind,
      ...(outcome.billing === 'none' &&
      settled &&
      outcome.error.details.retryAfterSeconds !== undefined
        ? { retryAfterSeconds: outcome.error.details.retryAfterSeconds }
        : {}),
      diagnostic: outcome.error.details.diagnostic,
      billing: outcome.billing,
      provider: setup.provider,
      model: setup.model,
      ...(outcome.cost !== null ? { costMicro: outcome.cost } : {}),
      ...(!settled ? { reservedMicro: estimate } : {}),
      settled,
      accounting
    }
  return {
    ok: true,
    content: outcome.response.content,
    provider: setup.provider,
    model: setup.model,
    costMicro: outcome.cost,
    inputTokens: outcome.response.inputTokens,
    outputTokens: outcome.response.outputTokens,
    // false: the call was paid but not recorded; the reservation (at the
    // estimate) still counts against the cap until ops reconciles it.
    ...(promptVersion ? { promptVersion } : {}),
    settled,
    accounting
  }
}

/**
 * Thinking room per effort, as Gemini's (`lib/providers/gemini.ts`; no
 * effort: the room kept when the model decides how much to think).
 */
const openAiThinkingRoom = {
  none: 0,
  low: 1_024,
  medium: 4_096,
  high: 16_384,
  unset: 4_096
} as const
/** The largest answer a v2 call may ask for (`runInput`). */
const maxOutputTokens = 65_536
/** How v2 calls are sent to the second provider (REL-PRV). */
const openAiOptions = { strict: false, serviceTier: 'default' } as const

type Usage = {
  inputTokens: number
  outputTokens: number
  cachedInputTokens?: number
  cacheWriteInputTokens?: number
}

/**
 * The live provider's request body, cost ceiling, adapter and real cost.
 * REL-PRV: Gemini (D5) or, chosen by name, OpenAI's Responses API, both
 * behind the same `AiProvider` contract and metered the same way.
 */
function liveProvider(
  setup: Extract<
    AiSetup,
    { ready: true; provider: 'gemini' | 'openai' | 'anthropic' }
  >,
  request: AiProviderRequest,
  fetchImpl: typeof fetch | undefined,
  startedAt: number,
  visionTokens = 0
): {
  /** The request as it is sent. */
  request: AiProviderRequest
  body: () => string
  estimate: (body: string) => number
  provider: () => AiProvider
  cost: (usage: Usage) => number
  priceVersion: string
} {
  if (setup.provider === 'anthropic') {
    return {
      request,
      body: () => anthropicRequestBody(request),
      estimate: () => anthropicEstimateMicro(setup.model, request),
      provider: () =>
        new AnthropicMessagesProvider({
          apiKey: setup.apiKey,
          fetch: fetchImpl
        }),
      cost: (usage) => anthropicCostMicro(setup.model, usage),
      priceVersion: 'anthropic-' + setup.model + '-standard-v2'
    }
  }
  if (setup.provider === 'openai') {
    const model = setup.model,
      options = visionTokens
        ? { ...openAiOptions, imageDetail: 'high' as const }
        : openAiOptions
    // OpenAI counts its thinking inside `max_output_tokens`: the answer room
    // asked for plus the same thinking room Gemini gets, so an answer is not
    // cut short by its own thinking. The body and the ceiling use it alike.
    const sent: AiProviderRequest = {
      ...request,
      maxOutputTokens: Math.min(
        maxOutputTokens,
        request.maxOutputTokens +
          openAiThinkingRoom[request.reasoningEffort ?? 'unset']
      )
    }
    return {
      request: sent,
      body: () => {
        // Ordinary calls remain text-only; only a fixed server workflow can opt into verified image inputs.
        if (sent.images?.length && !visionTokens)
          throw new AiProviderError('rejected_request', 'none', {
            diagnostic: 'images_unsupported'
          })
        const body = responsesRequestBody(sent, options)
        if (
          Buffer.byteLength(
            visionTokens
              ? responsesRequestBody({ ...sent, images: [] }, openAiOptions)
              : body,
            'utf8'
          ) > openAiMaxRequestBytes ||
          Buffer.byteLength(body, 'utf8') > 16000000
        )
          throw new AiProviderError('rejected_request', 'none', {
            diagnostic: 'request_too_large'
          })
        return body
      },
      estimate: (body) => {
        if (!visionTokens)
          return openAiEstimateMicro(model, body, sent.maxOutputTokens)
        const text = responsesRequestBody(
            { ...sent, images: [] },
            openAiOptions
          ),
          inputTokens =
            Buffer.byteLength(text, 'utf8') +
            openAiProtocolOverhead +
            visionTokens
        if (inputTokens > 272000)
          throw new AiProviderError('rejected_request', 'none', {
            diagnostic: 'vision_context_limit'
          })
        return openAiCostMicro(model, {
          inputTokens,
          outputTokens: sent.maxOutputTokens
        })
      },
      provider: () =>
        new OpenAiResponsesProvider({
          apiKey: setup.apiKey,
          baseUrl: setup.baseUrl,
          fetch: fetchImpl,
          options
        }),
      cost: (usage) => openAiCostMicro(model, usage),
      priceVersion: 'openai-standard-2026-10-29'
    }
  }
  const model = setup.model
  const imagePages =
    request.images?.reduce(
      (sum, file) =>
        sum +
        (file.mediaType === 'application/pdf'
          ? (file.estimatedPages ?? 20)
          : 1),
      0
    ) ?? 0
  return {
    request,
    body: () => geminiRequestBody(request),
    estimate: (body) => {
      const textBody = request.images?.length
        ? geminiRequestBody({ ...request, images: [] })
        : body
      // Unmeasured legacy pictures reserve the full context conservatively.
      // Flash has one rate across that context; Pro's cheaper tier ends at
      // 200k, so refuse it unless the entire conservative estimate fits.
      if (
        estimatedGeminiInputTokens(model, textBody, 0) >
          geminiContextLimit(model) ||
        (model === 'gemini-2.5-pro' &&
          estimatedGeminiInputTokens(model, textBody, imagePages) >
            geminiContextLimit(model))
      )
        throw new AiProviderError('rejected_request', 'none', {
          diagnostic: 'context_limit'
        })
      return geminiEstimateMicro(
        model,
        textBody,
        geminiOutputTokens(request),
        imagePages
      )
    },
    provider: () =>
      new GeminiProvider({ apiKey: setup.apiKey, fetch: fetchImpl }),
    cost: (usage) => geminiCostMicro(model, usage, startedAt),
    priceVersion: geminiPriceVersion(model, startedAt)
  }
}
