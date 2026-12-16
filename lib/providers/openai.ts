import 'server-only'
import {
  AiProviderError,
  type AiProvider,
  type AiProviderRequest,
  type AiProviderResponse
} from './contracts'
import {
  BodyTooLarge,
  readBounded,
  retryAfterSeconds as retryAfter,
  safeToken as token
} from './bounded-read'

// Responses API adapter using native fetch, following
// https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses
// and https://developers.openai.com/api/docs/guides/error-codes (read 2026-10-29).

/** Largest accepted response body; larger bodies are aborted unread. */
export const maxResponseBytes = 1_048_576
const maxErrorBytes = 65_536

const accountCodes = new Set([
  'insufficient_quota',
  'credit_balance_exhausted',
  'organization_spend_limit_exceeded',
  'project_spend_limit_exceeded',
  'organization_usage_limit_exceeded'
])
// Only failures that prove no connection was made are known to be unbilled.
// A reset or socket error may happen after the request reached the provider.
const notConnectedCauses = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED'])

type Usage = {
  inputTokens: number
  outputTokens: number
  cachedInputTokens?: number
}

/**
 * How a request is sent. The email rewriting uses the defaults. The v2
 * calls (REL-PRV) send their schemas as a guide (`strict: false`: code
 * checks every answer itself; most v2 schemas are not written for strict
 * mode) and ask for the standard tier, whose prices the cost ceiling uses.
 */
export type ResponsesOptions = {
  strict?: boolean
  serviceTier?: 'default'
  imageDetail?: 'high'
}

/** The exact JSON body sent; also the input to the cost ceiling. */
export function responsesRequestBody(
  request: AiProviderRequest,
  options: ResponsesOptions = {}
) {
  if (!request.schema)
    throw new AiProviderError('rejected_request', 'none', {
      diagnostic: 'schema_required'
    })
  if (request.images?.length && !options.imageDetail)
    throw new AiProviderError('rejected_request', 'none', {
      diagnostic: 'images_unsupported'
    })
  return JSON.stringify({
    model: request.model,
    instructions: request.system,
    input: request.images?.length
      ? [
          {
            role: 'user',
            content: [
              { type: 'input_text', text: request.user },
              ...request.images.map((image) => ({
                type: 'input_image',
                image_url:
                  'data:' + image.mediaType + ';base64,' + image.base64,
                detail: options.imageDetail
              }))
            ]
          }
        ]
      : request.user,
    max_output_tokens: request.maxOutputTokens,
    ...(request.reasoningEffort
      ? { reasoning: { effort: request.reasoningEffort } }
      : {}),
    // Pasted source and brand facts are not kept by the provider for retrieval.
    store: false,
    ...(options.serviceTier ? { service_tier: options.serviceTier } : {}),
    ...(request.safetyIdentifier
      ? { safety_identifier: request.safetyIdentifier }
      : {}),
    text: {
      format: {
        type: 'json_schema',
        name: request.schema.name,
        schema: request.schema.definition,
        strict: options.strict ?? true
      }
    }
  })
}

function usageOf(body: unknown): Usage | undefined {
  const usage = (body as { usage?: Record<string, unknown> } | null)?.usage
  if (!usage || typeof usage !== 'object') return undefined
  const input = Number(usage.input_tokens)
  const output = Number(usage.output_tokens)
  if (
    !Number.isSafeInteger(input) ||
    !Number.isSafeInteger(output) ||
    input < 0 ||
    output < 0
  )
    return undefined
  const details = usage.input_tokens_details as
    { cached_tokens?: unknown } | undefined
  const cached = Number(details?.cached_tokens ?? 0)
  return {
    inputTokens: input,
    outputTokens: output,
    cachedInputTokens: Number.isSafeInteger(cached) && cached >= 0 ? cached : 0
  }
}

export class OpenAiResponsesProvider implements AiProvider {
  constructor(
    private readonly config: {
      apiKey: string
      baseUrl: string
      fetch?: typeof fetch
      /** How requests are sent (REL-PRV); the defaults otherwise. */
      options?: ResponsesOptions
    }
  ) {}

  async generate(request: AiProviderRequest): Promise<AiProviderResponse> {
    const body = responsesRequestBody(request, this.config.options)
    const started = Date.now()
    const controller = new AbortController()
    const timer = setTimeout(
      () => controller.abort(),
      request.timeoutMs ?? 60_000
    )
    const doFetch = this.config.fetch ?? fetch
    let response: Response
    let text: string | null
    try {
      try {
        response = await doFetch(`${this.config.baseUrl}/responses`, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${this.config.apiKey}`,
            'content-type': 'application/json'
          },
          body,
          signal: controller.signal,
          redirect: 'error',
          cache: 'no-store'
        })
      } catch (error) {
        if (controller.signal.aborted)
          throw new AiProviderError('timeout', 'unknown', {
            diagnostic: 'timeout'
          })
        const cause = (error as { cause?: { code?: unknown } })?.cause?.code
        const connected = !notConnectedCauses.has(String(cause))
        throw new AiProviderError(
          'unavailable',
          connected ? 'unknown' : 'none',
          {
            diagnostic: `network:${token(cause, 32) || 'error'}`
          }
        )
      }
      try {
        text = await readBounded(
          response,
          response.ok ? maxResponseBytes : maxErrorBytes
        )
      } catch (error) {
        if (controller.signal.aborted)
          throw new AiProviderError('timeout', 'unknown', {
            diagnostic: 'timeout'
          })
        if (error instanceof BodyTooLarge && !response.ok) text = null
        else
          throw new AiProviderError('invalid_output', 'unknown', {
            diagnostic:
              error instanceof BodyTooLarge ? 'response_too_large' : 'body_read'
          })
      }
    } finally {
      clearTimeout(timer)
    }
    let parsed: unknown = null
    try {
      parsed = text ? JSON.parse(text) : null
    } catch {
      parsed = null
    }
    const status = response.status
    const requestId = token(response.headers.get('x-request-id'), 80)
    const diagnostic = (code: string, parameter?: string) =>
      [
        String(status),
        code,
        parameter && `param:${parameter}`,
        requestId && `request:${requestId}`
      ]
        .filter(Boolean)
        .join(' ')
    if (!response.ok) {
      const error = (
        parsed as {
          error?: { code?: unknown; type?: unknown; param?: unknown }
        } | null
      )?.error
      const code = token(error?.code)
      const type = token(error?.type)
      const parameter = [
        'model',
        'reasoning',
        'reasoning.effort',
        'text.format',
        'text.format.schema',
        'text.format.strict',
        'text.format.type',
        'text.format.name',
        'max_output_tokens',
        'input',
        'instructions',
        'service_tier',
        'temperature'
      ].find((name) => name === error?.param)
      if (status === 401)
        throw new AiProviderError('setup_required', 'none', {
          diagnostic: diagnostic('invalid_api_key')
        })
      if (
        status === 403 ||
        (status === 429 &&
          (accountCodes.has(code) || type === 'insufficient_quota'))
      )
        throw new AiProviderError('provider_account', 'none', {
          diagnostic: diagnostic(code || type || 'account')
        })
      if (status === 429)
        throw new AiProviderError('rate_limited', 'none', {
          retryAfterSeconds: retryAfter(response.headers),
          diagnostic: diagnostic(code || 'rate_limit')
        })
      if (
        status === 503 &&
        type === 'service_unavailable_error' &&
        code === 'server_is_overloaded' &&
        parsed !== null &&
        typeof parsed === 'object' &&
        !('output' in parsed) &&
        !('usage' in parsed)
      )
        throw new AiProviderError('unavailable', 'unknown', {
          diagnostic: diagnostic(code),
          retryAfterSeconds: retryAfter(response.headers) ?? 10
        })
      // A server error or timeout may follow accepted work: outcome unknown.
      if (status >= 500 || status === 408 || status === 409)
        throw new AiProviderError('unavailable', 'unknown', {
          diagnostic: diagnostic(code || 'server_error')
        })
      throw new AiProviderError('rejected_request', 'none', {
        diagnostic: diagnostic(code || type || 'invalid_request', parameter)
      })
    }
    const usage = usageOf(parsed)
    const billing = usage ? 'usage' : 'unknown'
    const result = parsed as {
      id?: unknown
      model?: unknown
      status?: unknown
      incomplete_details?: { reason?: unknown } | null
      error?: { code?: unknown } | null
      output?: unknown
    } | null
    if (!result || typeof result !== 'object')
      throw new AiProviderError('invalid_output', 'unknown', {
        diagnostic: diagnostic('unreadable_body')
      })
    if (result.status === 'incomplete')
      throw new AiProviderError('incomplete', billing, {
        usage,
        diagnostic: diagnostic(
          `incomplete:${token(result.incomplete_details?.reason, 32) || 'unknown'}`
        )
      })
    if (result.status === 'failed') {
      const code = token(result.error?.code) || 'failed'
      throw new AiProviderError(
        code === 'rate_limit_exceeded'
          ? 'rate_limited'
          : code === 'server_error'
            ? 'unavailable'
            : 'invalid_output',
        billing,
        { usage, diagnostic: diagnostic(code) }
      )
    }
    if (result.status !== 'completed')
      throw new AiProviderError('invalid_output', billing, {
        usage,
        diagnostic: diagnostic(`status:${token(result.status, 16)}`)
      })
    const items = Array.isArray(result.output) ? result.output : []
    const messages = items.filter(
      (
        item
      ): item is {
        type: string
        phase?: unknown
        status?: unknown
        content?: unknown
      } =>
        !!item &&
        typeof item === 'object' &&
        (item as { type?: unknown }).type === 'message'
    )
    // Responses may include commentary before the final answer, and split
    // answer text across content parts. Never assume the first message is it.
    const final = messages.filter((message) => message.phase === 'final_answer')
    const selected = final.length
      ? final
      : messages.filter((message) => message.phase !== 'commentary')
    const allParts = messages.flatMap((message) =>
      Array.isArray(message.content) ? message.content : []
    ) as Array<{
      type?: unknown
      text?: unknown
    } | null>
    if (allParts.some((part) => part?.type === 'refusal'))
      throw new AiProviderError('refused', billing, {
        usage,
        diagnostic: diagnostic('refusal')
      })
    if (
      selected.some((message) =>
        ['incomplete', 'in_progress'].includes(String(message.status))
      )
    )
      throw new AiProviderError('incomplete', billing, {
        usage,
        diagnostic: diagnostic('message_incomplete')
      })
    const parts = selected.flatMap((message) =>
      Array.isArray(message.content) ? message.content : []
    ) as typeof allParts
    const output = parts
      .filter(
        (part) => part?.type === 'output_text' && typeof part.text === 'string'
      )
      .map((part) => part!.text as string)
      .join('')
    if (!output || !usage)
      throw new AiProviderError('invalid_output', billing, {
        usage,
        diagnostic: diagnostic(output ? 'usage_missing' : 'no_output_text')
      })
    let content: unknown
    try {
      // Best-effort schema calls may wrap complete JSON in a code fence.
      // Remove only that outer wrapper; never repair or accept partial JSON.
      const fenced =
        this.config.options?.strict === false
          ? /^\s*```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```\s*$/i.exec(output)
          : null
      content = JSON.parse(fenced?.[1] ?? output)
    } catch {
      throw new AiProviderError('invalid_output', 'usage', {
        usage,
        diagnostic: diagnostic('malformed_json')
      })
    }
    return {
      content,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      cachedInputTokens: usage.cachedInputTokens,
      latencyMs: Date.now() - started,
      providerResponseId: token(result.id, 120) || undefined,
      model: token(result.model, 80) || undefined
    }
  }
}
