// Standard paid-tier text price ceilings in micro-USD per million tokens,
// from https://ai.google.dev/gemini-api/docs/pricing (verified 2026-12-10).
// Reservations use these conservative ceilings. Measured token costs use
// the published rate effective when the request started, below. Neither
// number is an invoice: a free-tier project may have no provider charge.
export const geminiModels = {
  'gemini-2.5-flash-lite': {
    input: 100_000,
    cachedInput: 10_000,
    output: 400_000
  },
  // Up to 200k input tokens. geminiContextLimit enforces this priced tier.
  'gemini-2.5-pro': {
    input: 1_250_000,
    cachedInput: 125_000,
    output: 10_000_000
  },
  'gemini-2.5-flash': {
    input: 300_000,
    cachedInput: 30_000,
    output: 2_500_000
  },
  'gemini-3.1-flash-lite': {
    input: 250_000,
    cachedInput: 25_000,
    output: 1_500_000
  },
  'gemini-3-flash-preview': {
    input: 500_000,
    cachedInput: 50_000,
    output: 3_000_000
  },
  // Read 2026-11-24 from the same page. Google's named replacement for
  // 2.5 Flash (it routes 2.5 Flash calls here from 1 December 2026), at the
  // same price.
  'gemini-3.5-flash-lite': {
    input: 300_000,
    cachedInput: 30_000,
    output: 2_500_000
  },
  // Reservation ceiling. Actual usage has a date-aware promotional rate below.
  'gemini-3.8-flash': {
    input: 1_500_000,
    cachedInput: 150_000,
    output: 7_500_000
  },
  // PHOTO-TAG-001 (owner request, 15 Dec 2026: stronger design models).
  // Prompts up to 200k tokens; geminiContextLimit keeps calls in that tier.
  // https://ai.google.dev/gemini-api/docs/pricing (read 2026-12-15).
  'gemini-3.1-pro-preview': {
    input: 2_000_000,
    cachedInput: 200_000,
    output: 12_000_000
  },
  // Gemini 4, from https://aistudio.google.com/docs/latest-model (read
  // 2026-12-15). No cached-input price is published there, so cached input
  // is reserved and measured at the full input price (never under-counted).
  'gemini-4-hydrogen': {
    input: 1_500_000,
    cachedInput: 1_500_000,
    output: 7_500_000
  },
  'gemini-4-neon': {
    input: 3_000_000,
    cachedInput: 3_000_000,
    output: 15_000_000
  },
  'gemini-4-carbon': {
    input: 4_000_000,
    cachedInput: 4_000_000,
    output: 20_000_000
  }
} as const

export type GeminiModel = keyof typeof geminiModels

/**
 * Decision D5: a cheap model labels and classifies, a stronger one writes
 * copy and judges it. The agent plan (AGENT_MAP.md) adds `plan` for rare,
 * hard reasoning (Brand strategist, Brief writer, Calendar planner, Art
 * director, Section designer).
 *
 * AI-MDL-001: Google closed 2.5 Flash and 2.5 Pro to new users and shuts
 * both down on 1 December 2026 (deprecations page, read 2026-11-24), so the
 * defaults moved to the replacements Google names: 3.5 Flash-Lite for
 * copy and review, 3.8 Flash for plan. Settings can still choose any priced
 * model.
 *
 * INB-LBL-FIX: 2.5 Flash-Lite answers 404 (model not found) on the live
 * Gemini API since 26 November 2026, so every inbox label job failed and no
 * competitor email was labelled. The label tier moves to 3.5 Flash-Lite,
 * the model Google recommends and the copy/review tiers already use.
 */
export const defaultGeminiModels = {
  label: 'gemini-3.5-flash-lite',
  copy: 'gemini-3.5-flash-lite',
  /** Judging and second tries: inspectors, low-confidence re-tags. */
  review: 'gemini-3.5-flash-lite',
  plan: 'gemini-3.8-flash'
} as const satisfies Record<string, GeminiModel>

export type AiPurpose = keyof typeof defaultGeminiModels

/**
 * Conservative allowance per Gemini 3.x picture or verified PDF page.
 * https://aistudio.google.com/docs/media-resolution (read 2026-12-10) documents
 * 1,120 image tokens at default/high and 2,240 at ultra-high. Keep the existing
 * larger reservation rather than lower an established spending guard.
 * Legacy 2.5 images use dimension-dependent tiling, so this allowance cannot
 * certify arbitrary tall pictures; estimatedGeminiInputTokens fails closed.
 */
export const imageTokenAllowance = 8_000

/** Allowance for framing tokens around the request. */
export const protocolOverheadTokens = 2_000

export function isGeminiModel(value: string): value is GeminiModel {
  return Object.hasOwn(geminiModels, value)
}

type GeminiPrice = { input: number; cachedInput: number; output: number }
type GeminiUsage = {
  inputTokens: number
  outputTokens: number
  cachedInputTokens?: number
}

/** Our supported pricing tier, not a claim that every model's context is this size. */
export function geminiContextLimit(model: GeminiModel) {
  return model === 'gemini-2.5-pro' || model === 'gemini-3.1-pro-preview'
    ? 200_000
    : 1_048_576
}

/**
 * No dimensions or explicit media resolution reach this pricing interface.
 * A 2.5 visual input can consume the whole allowed context. Adding the text
 * and framing makes that request exceed our verified ceiling, so the caller
 * must refuse it before dispatch rather than assume that 8k is sufficient.
 * The normal 3.x design path keeps its existing conservative image allowance.
 */
export function estimatedGeminiInputTokens(
  model: GeminiModel,
  serializedRequest: string,
  imageCount = 0
) {
  const visualTokens =
    imageCount > 0 && model.startsWith('gemini-2.5')
      ? geminiContextLimit(model)
      : imageCount * imageTokenAllowance
  return (
    Buffer.byteLength(serializedRequest, 'utf8') +
    protocolOverheadTokens +
    visualTokens
  )
}

function costAtPrice(price: GeminiPrice, usage: GeminiUsage) {
  const cached = Math.min(usage.cachedInputTokens ?? 0, usage.inputTokens)
  return Math.ceil(
    ((usage.inputTokens - cached) * price.input +
      cached * price.cachedInput +
      usage.outputTokens * price.output) /
      1_000_000
  )
}

/**
 * Paid standard-tier cost at the request's usage date. Google publishes half
 * rates for 3.8 Flash through December 31, 2026; the full rates start January 1,
 * 2027: https://aistudio.google.com/docs/pricing#gemini-3.8-flash (read 2026-12-10).
 * Reservations use geminiCostCeilingMicro instead. Historical ledger rows are
 * not rewritten by this function; callers can supply a known request timestamp.
 */
export function geminiCostMicro(
  model: GeminiModel,
  usage: GeminiUsage,
  at: number | Date = Date.now()
) {
  const timestamp = at instanceof Date ? at.getTime() : at
  const price =
    model === 'gemini-3.8-flash' &&
    Number.isFinite(timestamp) &&
    timestamp < Date.UTC(2027, 0, 1)
      ? { input: 750_000, cachedInput: 75_000, output: 3_750_000 }
      : geminiModels[model]
  return costAtPrice(price, usage)
}

/** Snapshot at dispatch, using the same effective date as geminiCostMicro. */
export function geminiPriceVersion(
  model: GeminiModel,
  at: number | Date = Date.now()
) {
  const timestamp = at instanceof Date ? at.getTime() : at
  return model === 'gemini-3.8-flash'
    ? Number.isFinite(timestamp) && timestamp < Date.UTC(2027, 0, 1)
      ? 'gemini-standard-3.8-through-2026-12-31'
      : 'gemini-standard-3.8-from-2027-01-01'
    : 'gemini-standard-2026-12-10'
}

/** Stable future-rate reservation ceiling; never use a promotion to reserve less. */
export function geminiCostCeilingMicro(model: GeminiModel, usage: GeminiUsage) {
  return costAtPrice(geminiModels[model], usage)
}

/**
 * Upper bound for one request: a tokenizer emits at most one token per UTF-8
 * byte, so the serialized request's byte length plus framing bounds input
 * tokens. Output (which includes thinking tokens) is charged at the full
 * `maxOutputTokens`.
 */
export function geminiEstimateMicro(
  model: GeminiModel,
  serializedRequest: string,
  maxOutputTokens: number,
  imageCount = 0
) {
  return Math.max(
    1,
    geminiCostCeilingMicro(model, {
      inputTokens: estimatedGeminiInputTokens(
        model,
        serializedRequest,
        imageCount
      ),
      outputTokens: maxOutputTokens
    })
  )
}
