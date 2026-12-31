import 'server-only'
import { z } from 'zod'
import { readBounded, retryAfterSeconds, safeToken } from './bounded-read'
import { claudeReadyImages } from './anthropic-images'
import {
  AiProviderError,
  type AiImage,
  type AiProvider,
  type AiProviderRequest,
  type AiProviderResponse
} from './contracts'

export const claudeDesignModel = 'claude-opus-5-5'
export const claudePreparationModel = 'claude-sonnet-5-5'
/**
 * GROS-SMART-012: every GROS chat. It thinks before it answers; the
 * preparation model above answers without thinking, for the design steps
 * that were measured with it.
 */
export const claudeChatModel = 'claude-sonnet-5-6'
/**
 * ADM-EMAIL-CATALOG-002: labelling (every inbox email, the admin email
 * library and the other `label` agents) runs on Haiku when an Anthropic key
 * is set, because it reads whole email screenshots for less than the Gemini
 * label model.
 */
export const claudeLabelModel = 'claude-haiku-5-5'
export const claudeModels = [
  claudeDesignModel,
  claudePreparationModel,
  claudeChatModel,
  claudeLabelModel
] as const
export type ClaudeModel = (typeof claudeModels)[number]
type Rates = { input: number; output: number; cacheRead: number }
const prices: Record<ClaudeModel, Rates> = {
  [claudeDesignModel]: { input: 4, output: 20, cacheRead: 0.2 },
  [claudePreparationModel]: { input: 2, output: 10, cacheRead: 0.1 },
  [claudeChatModel]: { input: 2, output: 10, cacheRead: 0.1 },
  [claudeLabelModel]: { input: 0.1, output: 0.5, cacheRead: 0.01 }
}
/** Haiku 5.5 is priced by prompt length: a longer prompt pays five times. */
const longPromptTokens = 100_000
const longPromptPrices: Partial<Record<ClaudeModel, Rates>> = {
  [claudeLabelModel]: { input: 0.5, output: 2.5, cacheRead: 0.05 }
}
/** The answer may name a dated snapshot of the model that was asked for. */
export const sameClaudeModel = (answered: string, asked: string) =>
  answered === asked || answered.startsWith(asked + '-')
const api = 'https://api.anthropic.com/v1'
const apiVersion = '2026-10-21'
const maxResponseBytes = 2_000_000
const maxRequestBytes = 24_000_000

// Bill ordinary input, cache reads and output at their respective rates.
export function anthropicCostMicro(
  model: ClaudeModel,
  usage: {
    inputTokens: number
    outputTokens: number
    cachedInputTokens?: number
    cacheWriteInputTokens?: number
  }
) {
  const read = usage.cachedInputTokens ?? 0
  const written = usage.cacheWriteInputTokens ?? 0
  const rates =
    (usage.inputTokens > longPromptTokens && longPromptPrices[model]) ||
    prices[model]
  return Math.ceil(
    rates.input * (usage.inputTokens - read - written) +
      rates.cacheRead * read +
      1.25 * rates.input * written +
      rates.output * usage.outputTokens
  )
}

/** The instructions as they are sent, with the answer shape at the end. */
const systemText = (request: AiProviderRequest) =>
  // The reference schemas exceed the provider's strict grammar limits. Give
  // Claude the full contract, and validate its parsed answer in the existing agent.
  request.schema && request.responseKind === 'json'
    ? `${request.system}\n\nReturn one JSON value matching this schema with no surrounding text:\n${JSON.stringify(request.schema.definition)}`
    : request.system

export function anthropicRequestBody(request: AiProviderRequest) {
  const shared = request.claudeSharedContext
  if (
    !claudeModels.some((model) => model === request.model) ||
    (request.responseKind === 'json' && !request.schema)
  )
    throw new AiProviderError('rejected_request', 'none')

  const text = systemText(request)
  const system = request.cacheSystem
    ? [
        {
          type: 'text',
          text,
          cache_control: { type: 'ephemeral', ttl: '5m' }
        }
      ]
    : text
  // A PDF goes as a document block; every other file as a picture.
  const imageBlock = ({ mediaType, base64 }: AiImage) => ({
    type: mediaType === 'application/pdf' ? 'document' : 'image',
    source: { type: 'base64', media_type: mediaType, data: base64 }
  })
  const sharedBlocks = shared
    ? [{ type: 'text', text: shared.text }, ...shared.images.map(imageBlock)]
    : []
  // Cache ends before the current section and its previously locked assignments.
  const prefix = sharedBlocks.map((block, i) =>
    i === sharedBlocks.length - 1
      ? { ...block, cache_control: { type: 'ephemeral', ttl: '5m' } }
      : block
  )
  const body = JSON.stringify({
    model: request.model,
    system,
    max_tokens: request.maxOutputTokens,
    // Labelling answers a fixed form: Haiku runs without thinking, at low
    // effort unless the agent asks for more.
    ...(request.model === claudeLabelModel
      ? {}
      : {
          thinking:
            request.model === claudePreparationModel
              ? { type: 'between_tools' }
              : { type: 'adaptive', display: 'omitted' }
        }),
    output_config: {
      effort:
        request.reasoningEffort === 'none' ||
        (request.model === claudeLabelModel && !request.reasoningEffort)
          ? 'low'
          : (request.reasoningEffort ?? 'medium')
    },
    messages: [
      {
        role: 'user',
        content: [
          ...prefix,
          {
            type: 'text',
            text: request.user || 'Follow the design instructions.'
          },
          ...(request.images ?? []).map(imageBlock)
        ]
      }
    ]
  })
  if (Buffer.byteLength(body) > maxRequestBytes)
    throw new AiProviderError('rejected_request', 'none', {
      diagnostic: 'request_too_large'
    })
  return body
}

export function anthropicEstimateMicro(
  model: ClaudeModel,
  request: AiProviderRequest
) {
  // A byte per text token, a full high-resolution allowance per image, and
  // protocol headroom. max_tokens includes any reasoning and answer alike.
  const shared = request.claudeSharedContext
  const textBytes = Buffer.byteLength(
    anthropicRequestBody({
      ...request,
      images: [],
      claudeSharedContext: shared ? { ...shared, images: [] } : undefined
    })
  )
  // A tall picture may become up to eight slices; a PDF up to twenty pages.
  const files = [...(request.images ?? []), ...(shared?.images ?? [])]
  const fileTokens = files.reduce(
    (sum, { mediaType }) =>
      sum +
      (mediaType === 'application/pdf'
        ? 60_000
        : model === claudeLabelModel
          ? 15_000
          : 4_784),
    0
  )
  const inputTokens = textBytes + fileTokens + 1_024
  if (inputTokens + request.maxOutputTokens > 1_000_000)
    throw new AiProviderError('rejected_request', 'none', {
      diagnostic: 'context_limit'
    })
  return anthropicCostMicro(model, {
    inputTokens,
    outputTokens: request.maxOutputTokens,
    ...(shared
      ? { cacheWriteInputTokens: inputTokens }
      : request.cacheSystem
        ? { cacheWriteInputTokens: Buffer.byteLength(systemText(request)) }
        : {})
  })
}

/**
 * The JSON value in an answer, or undefined when there is none. Claude may
 * put it in a code fence or write a line before or after it.
 */
export function readJson(text: string): unknown {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  for (const candidate of [
    text,
    text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)?.[1],
    start >= 0 && end > start ? text.slice(start, end + 1) : undefined
  ])
    if (candidate !== undefined)
      try {
        return JSON.parse(candidate)
      } catch {
        // The next reading may hold.
      }
  return undefined
}

const tokens = z.number().int().nonnegative().max(2_000_000)
const message = z.object({
  id: z.string(),
  model: z.string().min(1).max(100),
  stop_reason: z.string(),
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
  usage: z.object({
    input_tokens: tokens,
    output_tokens: tokens,
    cache_creation_input_tokens: tokens.nullish(),
    cache_creation: z
      .object({ ephemeral_1h_input_tokens: tokens.nullish() })
      .nullish(),
    cache_read_input_tokens: tokens.nullish()
  })
})

export class AnthropicMessagesProvider implements AiProvider {
  constructor(
    private readonly options: { apiKey: string; fetch?: typeof fetch }
  ) {}

  async generate(input: AiProviderRequest): Promise<AiProviderResponse> {
    const shared = input.claudeSharedContext
    // Labelling reads whole email screenshots: slice tall ones for Haiku.
    // Design steps keep the pictures they chose.
    const request: AiProviderRequest =
      input.model !== claudeLabelModel
        ? input
        : {
            ...input,
            images: await claudeReadyImages(input.images),
            ...(shared
              ? {
                  claudeSharedContext: {
                    ...shared,
                    images: await claudeReadyImages(shared.images)
                  }
                }
              : {})
          }
    const body = anthropicRequestBody(request)
    const start = Date.now()
    const signal = AbortSignal.timeout(request.timeoutMs ?? 60_000)
    let raw: unknown
    try {
      const response = await (this.options.fetch ?? fetch)(api + '/messages', {
        method: 'POST',
        redirect: 'error',
        signal,
        headers: {
          'content-type': 'application/json',
          'x-api-key': this.options.apiKey,
          'anthropic-version': apiVersion
        },
        body
      })
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined)
        const diagnostic = `http_${response.status}`
        if ([401, 402, 403].includes(response.status))
          throw new AiProviderError('provider_account', 'none', { diagnostic })
        if ([400, 404, 413, 422].includes(response.status))
          throw new AiProviderError('rejected_request', 'none', { diagnostic })
        if (response.status === 429)
          throw new AiProviderError('rate_limited', 'none', {
            diagnostic,
            retryAfterSeconds: retryAfterSeconds(response.headers)
          })
        throw new AiProviderError('unavailable', 'unknown', { diagnostic })
      }
      raw = JSON.parse(await readBounded(response, maxResponseBytes))
    } catch (error) {
      if (error instanceof AiProviderError) throw error
      throw new AiProviderError(
        signal.aborted ? 'timeout' : 'unavailable',
        'unknown'
      )
    }

    const parsed = message.safeParse(raw)
    if (!parsed.success || !sameClaudeModel(parsed.data.model, request.model))
      throw new AiProviderError('invalid_output', 'unknown')
    const answer = parsed.data
    const cacheWriteInputTokens = answer.usage.cache_creation_input_tokens ?? 0
    if (
      (cacheWriteInputTokens &&
        !request.claudeSharedContext &&
        !request.cacheSystem) ||
      answer.usage.cache_creation?.ephemeral_1h_input_tokens
    )
      throw new AiProviderError('unavailable', 'unknown', {
        diagnostic: 'unexpected_cache_write'
      })
    const cachedInputTokens = answer.usage.cache_read_input_tokens ?? 0
    const usage = {
      inputTokens:
        answer.usage.input_tokens + cachedInputTokens + cacheWriteInputTokens,
      outputTokens: answer.usage.output_tokens,
      cachedInputTokens,
      ...(cacheWriteInputTokens ? { cacheWriteInputTokens } : {})
    }
    if (answer.stop_reason === 'refusal')
      throw new AiProviderError('refused', 'usage', { usage })
    if (answer.stop_reason !== 'end_turn')
      throw new AiProviderError('incomplete', 'usage', { usage })
    const text = answer.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text ?? '')
      .join('')
      .trim()
    if (!text) throw new AiProviderError('invalid_output', 'usage', { usage })
    let content: unknown = text
    if (request.responseKind === 'json') {
      content = readJson(text)
      if (content === undefined)
        throw new AiProviderError('invalid_output', 'usage', {
          usage,
          diagnostic: 'malformed_json'
        })
    }
    return {
      content,
      ...usage,
      model: answer.model,
      providerResponseId: safeToken(answer.id, 200) || undefined,
      latencyMs: Date.now() - start
    }
  }
}

/** Verify API access using model metadata. This never calls Messages. */
export async function checkClaudeDesignConnection(
  key = process.env.ANTHROPIC_API_KEY,
  fetchImpl: typeof fetch = fetch
) {
  if (!key?.trim()) return { ready: false, reason: 'missing_key' }
  try {
    const response = await fetchImpl(api + '/models/' + claudeDesignModel, {
      headers: { 'x-api-key': key.trim(), 'anthropic-version': apiVersion },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(8_000)
    })
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      return { ready: false, reason: 'http_' + response.status }
    }
    const model = z
      .object({ id: z.literal(claudeDesignModel) })
      .safeParse(JSON.parse(await readBounded(response, 50_000)))
    return model.success
      ? { ready: true, model: claudeDesignModel }
      : { ready: false, reason: 'unrecognized_model' }
  } catch {
    return { ready: false, reason: 'connection_failed' }
  }
}
