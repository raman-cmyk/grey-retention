import { resolvePrompt } from '@/features/prompts/resolve'
import { createHash } from 'node:crypto'
import type { z } from 'zod'
import type { AiImage, AiProviderRequest } from '@/lib/providers/contracts'
import type { AiPurpose } from '@/lib/providers/gemini-pricing'
import type { AiRunResult } from '@/features/ai/run'
import type { AiBudgetGroup } from '@/features/ai/budget-ledger'
import {
  brandBookBlock,
  lessonsBlock,
  type MemoryRule,
  type MemoryStore
} from './memory'

/**
 * The agent runtime (MEM-001, AGENT_MAP.md "Harness"). Every agent in the
 * plan is an `AgentDefinition`: a name, a prompt version, a model purpose,
 * its instructions, and a strict answer shape. `runAgent` adds the shared
 * memory (Brand book, do's and don'ts) to the instructions, sends the call
 * through `runAi` (spend cap, fake by default), checks the answer against
 * the shape, and writes one run-log entry, whatever happens.
 */

export type AgentDefinition<I, O> = {
  /** Stable agent name, e.g. "section-tagger". Do's and don'ts target it. */
  name: string
  /** Bumped whenever the instructions change, e.g. "2026-11-11.1". */
  version: string
  purpose: AiPurpose
  /** What the agent is and what it must do. Memory is appended after it. */
  instructions: string
  /** Distinguish prompt variants while retaining shared learned rules/run names. */
  promptKey?: string
  /** Generated per-call constraints survive edits to the base instructions. */
  instructionContext?: string
  /** The task for this call. Untrusted content must be inside JSON here. */
  task: (input: I) => string
  /** Pictures for this call, e.g. a section crop or an email screenshot. */
  images?: (input: I) => AiImage[]
  /** JSON Schema sent to the model, and the zod check run on its answer. */
  schema: { name: string; definition: Record<string, unknown> }
  output: z.ZodType<O>
  maxOutputTokens: number
  temperature: number
  reasoningEffort?: 'none' | 'low' | 'medium' | 'high'
  /** Agents that judge their own industry read industry rules too. */
  usesBrandBook?: boolean
  /** The workflow needs the whole book; its AI preflight still bounds cost. */
  completeBrandBook?: boolean
}

export type RunVerdict = 'ok' | 'invalid_output' | 'failed'

export type AgentRunEntry = {
  agent: string
  version: string
  tenantId: string | null
  callerKey: string
  /** sha256 of the full prompt: same digest, same question. */
  promptDigest: string
  ruleIds: string[]
  brandBookVersion: number | null
  provider: string | null
  model: string | null
  costMicro: number
  verdict: RunVerdict
  /** Error code or validation summary; never prompt text or secrets. */
  detail: string | null
  output: unknown
}

export interface RunLog {
  record(entry: AgentRunEntry): Promise<string>
}

export class InMemoryRunLog implements RunLog {
  readonly entries: (AgentRunEntry & { id: string })[] = []
  async record(entry: AgentRunEntry) {
    const id = `run-${this.entries.length + 1}`
    this.entries.push({ ...entry, id })
    return id
  }
}

/** The `runAi` call, injected so tests and jobs choose the ledger. */
export type AiCall = (input: {
  tenantId: string | null
  callerKey: string
  /** Accounting identity; learned rules may intentionally use a shared name. */
  promptKey?: string
  promptVersion?: string
  purpose: AiPurpose
  /** Stable server-owned design/turn budget, never serialized to providers. */
  budgetGroup?: AiBudgetGroup
  request: Omit<AiProviderRequest, 'model' | 'timeoutMs'>
}) => Promise<AiRunResult>

export type AgentResult<O> =
  | {
      ok: true
      output: O
      runId: string
      rules: MemoryRule[]
      /** Which provider answered (REL-PRV). */
      provider: Extract<AiRunResult, { ok: true }>['provider']
    }
  | {
      ok: false
      code: string
      runId: string
      retryAfterSeconds?: number
      billing?: Extract<AiRunResult, { ok: false }>['billing']
      costMicro?: number
      reservedMicro?: number
      settled?: boolean
      accounting?: Extract<AiRunResult, { ok: false }>['accounting']
    }

export function buildInstructions(
  def: { instructions: string; completeBrandBook?: boolean },
  rules: readonly MemoryRule[],
  book: Parameters<typeof brandBookBlock>[0]
) {
  const bookBlock = brandBookBlock(
    book,
    def.completeBrandBook ? { complete: true } : undefined
  )
  return [def.instructions.trim(), bookBlock, lessonsBlock(rules)]
    .filter(Boolean)
    .join('\n\n')
}

export async function runAgent<I, O>(
  def: AgentDefinition<I, O>,
  input: I,
  ctx: {
    tenantId: string | null
    industry: string | null
    /** What the call is for, e.g. `section:<id>`; never a raw job id. */
    callerKey: string
    memory: MemoryStore
    log: RunLog
    ai: AiCall
    now?: string
    /**
     * Use another model tier for this call, e.g. `review` (Flash) to re-run
     * a low-confidence `label` (Flash-Lite) answer.
     */
    purpose?: AiPurpose
  }
): Promise<AgentResult<O>> {
  const now = ctx.now ?? new Date().toISOString()
  const resolved = await resolvePrompt(
    {
      key: def.promptKey ?? def.name,
      version: def.version,
      context: def.instructionContext
    },
    def.instructions,
    ctx.memory.promptEdit ? (key) => ctx.memory.promptEdit!(key) : undefined
  )
  def = {
    ...def,
    version: resolved.version,
    instructions: resolved.instructions,
    ...(resolved.purpose ? { purpose: resolved.purpose } : {})
  }
  const rules = await ctx.memory.rulesFor({
    tenantId: ctx.tenantId,
    industry: ctx.industry,
    agent: def.name,
    now
  })
  const book =
    def.usesBrandBook && ctx.tenantId
      ? await ctx.memory.brandBook(ctx.tenantId)
      : null
  const system = buildInstructions(def, rules, book)
  const user = def.task(input)
  const images = def.images ? def.images(input) : []
  const digest = createHash('sha256').update(
    `${def.name}@${def.version}\n${system}\n${user}`
  )
  for (const image of images)
    digest.update(`\n${image.mediaType}:${image.base64}`)
  const promptDigest = digest.digest('hex')
  const base = {
    agent: def.name,
    version: def.version,
    tenantId: ctx.tenantId,
    callerKey: ctx.callerKey,
    promptDigest,
    ruleIds: rules.map((r) => r.id),
    brandBookVersion: book?.version ?? null
  }
  const result = await ctx.ai({
    tenantId: ctx.tenantId,
    callerKey: `${def.name}:${ctx.callerKey}`,
    promptKey: def.promptKey ?? def.name,
    promptVersion: def.version,
    purpose: ctx.purpose ?? def.purpose,
    request: {
      system,
      user,
      maxOutputTokens: def.maxOutputTokens,
      temperature: def.temperature,
      responseKind: 'json',
      schema: def.schema,
      ...(def.reasoningEffort ? { reasoningEffort: def.reasoningEffort } : {}),
      ...(images.length ? { images } : {})
    }
  })
  if (!result.ok) {
    // Keep only a status and fixed request categories. Never persist raw
    // diagnostics: another provider or a test double may echo private input.
    const http = result.diagnostic?.match(/^([45][0-9]{2})(?: |$)/)?.[1]
    const category = result.diagnostic
      ?.split(' ')
      .find((part) =>
        [
          'schema_rejected',
          'thinking_rejected',
          'invalid_json_schema',
          'invalid_value',
          'unsupported_parameter',
          'unsupported_value',
          'model_not_found',
          'context_length_exceeded',
          'invalid_request_error',
          'malformed_json',
          'no_output_text',
          'usage_missing',
          'unreadable_body',
          'response_too_large',
          'body_read',
          'message_incomplete',
          'incomplete:max_output_tokens',
          'status:queued',
          'status:in_progress',
          'status:cancelled'
        ].includes(part)
      )
    const parameter = result.diagnostic
      ?.split(' ')
      .find((part) =>
        [
          'param:model',
          'param:reasoning',
          'param:reasoning.effort',
          'param:text.format',
          'param:text.format.schema',
          'param:text.format.strict',
          'param:text.format.type',
          'param:text.format.name',
          'param:max_output_tokens',
          'param:input',
          'param:instructions',
          'param:service_tier',
          'param:temperature'
        ].includes(part)
      )
    const billing = result.accounting?.billing ?? result.billing
    const settled = result.accounting?.settled ?? result.settled
    const costMicro =
      billing === 'unknown'
        ? undefined
        : result.accounting
          ? (result.accounting.reportedCostMicro ?? undefined)
          : result.costMicro
    const reservedMicro =
      settled === false
        ? (result.reservedMicro ?? result.accounting?.budgetCostMicro)
        : undefined
    const runId = await ctx.log.record({
      ...base,
      provider: result.accounting?.provider ?? result.provider ?? null,
      model: result.accounting?.model ?? result.model ?? null,
      costMicro: costMicro ?? 0,

      verdict: 'failed',
      detail: [
        result.code,
        http ? `http_${http}` : null,
        category,
        parameter,
        billing ? `billing_${billing}` : null,
        settled === false ? 'reservation_held' : null,
        settled === false && Number.isSafeInteger(reservedMicro)
          ? `reserved_micro_${reservedMicro}`
          : null
      ]
        .filter(Boolean)
        .join(':'),
      output: null
    })
    return {
      ok: false,
      code: result.code,
      runId,
      ...(billing === 'none' &&
      settled !== false &&
      result.retryAfterSeconds !== undefined
        ? { retryAfterSeconds: result.retryAfterSeconds }
        : {}),
      ...(billing ? { billing } : {}),
      ...(costMicro !== undefined ? { costMicro } : {}),
      ...(reservedMicro !== undefined ? { reservedMicro } : {}),
      ...(settled !== undefined ? { settled } : {}),
      ...(result.accounting ? { accounting: result.accounting } : {})
    }
  }
  const parsed = def.output.safeParse(result.content)
  if (!parsed.success) {
    const runId = await ctx.log.record({
      ...base,
      provider: result.provider,
      model: result.model,
      costMicro: result.costMicro,
      verdict: 'invalid_output',
      detail: parsed.error.issues
        .slice(0, 5)
        .map((i) => `${i.path.join('.') || '(root)'}: ${i.code}`)
        .join('; '),
      output: null
    })
    return { ok: false, code: 'invalid_output', runId }
  }
  const runId = await ctx.log.record({
    ...base,
    provider: result.provider,
    model: result.model,
    costMicro: result.costMicro,
    verdict: 'ok',
    detail: null,
    output: parsed.data
  })
  return {
    ok: true,
    output: parsed.data,
    runId,
    rules,
    provider: result.provider
  }
}
