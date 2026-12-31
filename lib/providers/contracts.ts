/** Server-side prompt-template reference; adapters never serialize this metadata. */
export type PromptReference = {
  key: string
  version: string
  /** Generated per-call constraints retained after the editable base. */
  context?: string
}

export type Page<T> = {
  items: T[]
  nextCursor: string | null
}

export type ConnectionHealth = {
  ok: boolean
  checkedAt: string
  latencyMs: number
  message: string
}

export interface ExternalRecord {
  externalId: string
  updatedAt?: string
  raw: Record<string, unknown>
}

export interface RetentionProvider {
  verifyConnection(): Promise<ConnectionHealth>
  listLists(cursor?: string): Promise<Page<ExternalRecord>>
  listSegments(cursor?: string): Promise<Page<ExternalRecord>>
  listCampaigns(cursor?: string): Promise<Page<ExternalRecord>>
  listFlows(cursor?: string): Promise<Page<ExternalRecord>>
  listMetrics(cursor?: string): Promise<Page<ExternalRecord>>
}

export type AiImage = {
  mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf'
  /** PDFs are bounded to 20 verified pages; reserve their visual input cost. */
  estimatedPages?: number
  /** Base64 without a data: prefix. */
  base64: string
}

export interface AiProviderRequest {
  /** Editable base and per-call context; provider adapters send only system. */
  prompt?: PromptReference
  system: string
  user: string
  model: string
  maxOutputTokens: number
  temperature: number
  responseKind: 'json' | 'text'
  /** Strict JSON Schema for structured output; required by real JSON adapters. */
  schema?: { name: string; definition: Record<string, unknown> }
  reasoningEffort?: 'none' | 'low' | 'medium' | 'high'
  timeoutMs?: number
  /** Hashed, non-identifying end-user identifier for provider abuse checks. */
  safetyIdentifier?: string
  /**
   * Pictures sent with the task (section crops, email screenshots). Only
   * JPEG, PNG and WebP; the adapter sends them after the task text.
   */
  images?: AiImage[]
  /**
   * GROS-SMART-012: `system` is the same from one message to the next, so
   * Claude keeps it for five minutes and the next message pays a twentieth
   * for it. Other providers ignore this.
   */
  cacheSystem?: true
  /**
   * The answer shape goes in the instructions instead of the provider's
   * strict schema setting. Gemini refuses a large schema there; the caller
   * always checks the answer itself.
   */
  schemaInPrompt?: true
  /** Stable Anthropic-only reference context, before the per-section task. */
  claudeSharedContext?: { text: string; images: AiImage[] }
}

export interface AiProviderResponse {
  content: unknown
  inputTokens: number
  outputTokens: number
  latencyMs: number
  cachedInputTokens?: number
  cacheWriteInputTokens?: number
  providerResponseId?: string
  model?: string
}

export interface AiProvider {
  generate(request: AiProviderRequest): Promise<AiProviderResponse>
}

/**
 * Typed provider failure. `billing` says whether the provider may have
 * charged: `none` (rejected before work), `usage` (usage is attached) or
 * `unknown` (retain the full estimate as a reservation until billing is
 * confirmed; never present that estimate as measured usage or retry it
 * automatically).
 */
export type AiFailureKind =
  | 'setup_required'
  | 'provider_account'
  | 'rate_limited'
  | 'unavailable'
  | 'timeout'
  | 'refused'
  | 'incomplete'
  | 'invalid_output'
  | 'rejected_request'

export class AiProviderError extends Error {
  constructor(
    readonly kind: AiFailureKind,
    readonly billing: 'none' | 'usage' | 'unknown',
    readonly details: {
      usage?: {
        inputTokens: number
        outputTokens: number
        cachedInputTokens?: number
        cacheWriteInputTokens?: number
      }
      retryAfterSeconds?: number
      /** Redacted diagnostic: status/code only, never prompt or output text. */
      diagnostic?: string
    } = {}
  ) {
    super(`AI provider ${kind}`)
  }
}
