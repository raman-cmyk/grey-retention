import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'

/** Usage features known to the per-client package allowance. */
export type BudgetFeature =
  'copy' | 'design' | 'assets' | 'playbook' | 'calendar' | 'gros' | 'learning'

export type Reservation =
  | { ok: true; reservationId: string }
  | { ok: false; code: 'cap_reached' | 'ledger_unavailable' }

/** Server-owned immutable workflow identity, independent of retry/revision. */
export type AiBudgetGroup = { kind: 'reference-email'; id: string }
const validGroup = (group: AiBudgetGroup) =>
  group.kind === 'reference-email' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    group.id
  )
/** Token-rate calculation and billing certainty, never a provider invoice. */
export type AiUsageReport = {
  version: 1
  agent: string
  promptVersion?: string
  provider: 'gemini' | 'openai' | 'anthropic'
  /** The configured model whose rates were used. */
  model: string
  /** Provider-returned alias, when supplied. */
  responseModel?: string
  providerResponseId?: string
  billing: 'usage' | 'none' | 'unknown'
  /** Null means the ceiling is exposure, not observed token cost. */
  reportedCostMicro: number | null
  inputTokens?: number
  outputTokens?: number
  cachedInputTokens?: number
  cacheWriteInputTokens?: number
  outcome: 'ok' | 'failed'
  priceVersion?: string
}

/**
 * Per-client spend cap (VISION section 10). A request reserves its upper-bound
 * cost before dispatch and settles the real cost afterwards. Operation ids
 * are unique per call (see runAi), so a reservation is settled once.
 * `tenantId: null` meters platform work against the platform's daily cap.
 */
export interface BudgetLedger {
  reserve(input: {
    tenantId: string | null
    operationId: string
    feature: BudgetFeature
    estimateMicro: number
    budgetGroup?: AiBudgetGroup
  }): Promise<Reservation>
  settle(input: {
    tenantId: string | null
    reservationId: string
    actualMicro: number
    budgetGroup?: AiBudgetGroup
    /** Same-transaction accounting metadata; old callers may omit it. */
    report?: AiUsageReport
  }): Promise<void>
}

/** Test and local double with the same cap semantics. */
export class InMemoryBudgetLedger implements BudgetLedger {
  readonly reservations = new Map<
    string,
    {
      tenantId: string | null
      operationId: string
      estimateMicro: number
      actualMicro: number | null
      budgetGroup?: AiBudgetGroup
      report?: AiUsageReport
    }
  >()
  constructor(private readonly capMicro: number) {}

  spentMicro(tenantId: string | null) {
    let total = 0
    for (const r of this.reservations.values())
      if (r.tenantId === tenantId) total += r.actualMicro ?? r.estimateMicro
    return total
  }

  async reserve(input: Parameters<BudgetLedger['reserve']>[0]) {
    const id = `${input.tenantId ?? 'platform'}:${input.operationId}`
    if (this.reservations.has(id))
      return { ok: false as const, code: 'ledger_unavailable' as const }
    if (
      !Number.isSafeInteger(input.estimateMicro) ||
      input.estimateMicro < 1 ||
      this.spentMicro(input.tenantId) + input.estimateMicro > this.capMicro
    )
      return { ok: false as const, code: 'cap_reached' as const }
    if (input.budgetGroup) {
      if (!input.tenantId || !validGroup(input.budgetGroup))
        return { ok: false as const, code: 'ledger_unavailable' as const }
      let groupSpent = 0
      for (const reservation of this.reservations.values())
        if (
          reservation.tenantId === input.tenantId &&
          reservation.budgetGroup?.id.toLowerCase() ===
            input.budgetGroup.id.toLowerCase()
        )
          groupSpent += reservation.actualMicro ?? reservation.estimateMicro
      if (groupSpent + input.estimateMicro > 1_000_000)
        return { ok: false as const, code: 'cap_reached' as const }
    }
    this.reservations.set(id, {
      tenantId: input.tenantId,
      operationId: input.operationId,
      estimateMicro: input.estimateMicro,
      actualMicro: null,
      ...(input.budgetGroup
        ? {
            budgetGroup: {
              ...input.budgetGroup,
              id: input.budgetGroup.id.toLowerCase()
            }
          }
        : {})
    })
    return { ok: true as const, reservationId: id }
  }

  async settle(input: Parameters<BudgetLedger['settle']>[0]) {
    if (!Number.isSafeInteger(input.actualMicro) || input.actualMicro < 0)
      throw new Error('Actual AI usage must be a nonnegative integer')
    const r = this.reservations.get(input.reservationId)
    if (!r || r.tenantId !== input.tenantId || r.actualMicro !== null)
      throw new Error('Usage reservation already closed')
    if (
      input.budgetGroup &&
      (r.budgetGroup?.id.toLowerCase() !== input.budgetGroup.id.toLowerCase() ||
        !validGroup(input.budgetGroup))
    )
      throw new Error('Usage reservation belongs to another design')
    if (input.actualMicro > r.estimateMicro && !r.budgetGroup)
      throw new Error('Actual usage exceeds reservation')
    if (input.actualMicro > r.estimateMicro) r.estimateMicro = input.actualMicro
    r.actualMicro = Math.max(0, input.actualMicro)
    if (input.report) r.report = structuredClone(input.report)
  }
}

/** Live usage commands added by GEM-002 (service role only). */
type LiveUsageRpc = {
  (
    fn: 'reserve_reference_design_usage',
    args: {
      t: string
      design: string
      operation: string
      feature: string
      estimate: number
    }
  ): PromiseLike<{
    data: string | null
    error: { code?: string; message?: string } | null
  }>
  (
    fn: 'settle_reference_design_usage',
    args: { t: string; design: string; reservation: string; actual: number }
  ): PromiseLike<{
    data: null
    error: { code?: string; message?: string } | null
  }>
  (
    fn: 'settle_reference_design_usage_report',
    args: {
      t: string
      design: string
      reservation: string
      actual: number
      report: AiUsageReport
    }
  ): PromiseLike<{
    data: null
    error: { code?: string; message?: string } | null
  }>
  (
    fn: 'reserve_ai_usage',
    args: { t: string; operation: string; feature: string; estimate: number }
  ): PromiseLike<{
    data: string | null
    error: { code?: string; message?: string } | null
  }>
  (
    fn: 'settle_ai_usage',
    args: { t: string; reservation: string; actual: number }
  ): PromiseLike<{
    data: null
    error: { code?: string; message?: string } | null
  }>
  (
    fn: 'reserve_platform_ai_usage',
    args: { operation: string; feature: string; estimate: number }
  ): PromiseLike<{
    data: string | null
    error: { code?: string; message?: string } | null
  }>
  (
    fn: 'settle_ai_usage_report',
    args: {
      t: string
      reservation: string
      actual: number
      report: AiUsageReport
    }
  ): PromiseLike<{
    data: null
    error: { code?: string; message?: string } | null
  }>
  (
    fn: 'settle_platform_ai_usage_report',
    args: { reservation: string; actual: number; report: AiUsageReport }
  ): PromiseLike<{
    data: null
    error: { code?: string; message?: string } | null
  }>
  (
    fn: 'settle_platform_ai_usage',
    args: { reservation: string; actual: number }
  ): PromiseLike<{
    data: null
    error: { code?: string; message?: string } | null
  }>
}

/**
 * Backed by the package allowance through public.reserve_ai_usage and
 * public.settle_ai_usage (migration 20260914090046, service role only). They
 * wrap private.reserve_budget / reconcile_budget, which enforce the cycle and
 * daily caps and alert owners at 80% with live wording. An `ai:` operation can
 * be reserved only once and is never auto-released, and owners can't reach
 * it through the fixture commands. Platform work (`tenantId: null`) goes to
 * public.reserve_platform_ai_usage / settle_platform_ai_usage (migration
 * 20260914090047), the platform's own daily cap. Pass a service-role client.
 */
export class SupabaseBudgetLedger implements BudgetLedger {
  // The generated types gain these RPCs at the next `pnpm supabase:types`;
  // until then the signatures above describe them exactly.
  private readonly rpc: LiveUsageRpc
  constructor(db: SupabaseClient<Database>) {
    this.rpc = db.rpc.bind(db) as unknown as LiveUsageRpc
  }

  async reserve(input: Parameters<BudgetLedger['reserve']>[0]) {
    if (
      input.budgetGroup &&
      (!input.tenantId || !validGroup(input.budgetGroup))
    )
      return { ok: false as const, code: 'ledger_unavailable' as const }
    const { data, error } =
      input.budgetGroup && input.tenantId
        ? await this.rpc('reserve_reference_design_usage', {
            t: input.tenantId,
            design: input.budgetGroup.id,
            operation: input.operationId,
            feature: input.feature,
            estimate: input.estimateMicro
          })
        : input.tenantId === null
          ? await this.rpc('reserve_platform_ai_usage', {
              operation: input.operationId,
              feature: input.feature,
              estimate: input.estimateMicro
            })
          : await this.rpc('reserve_ai_usage', {
              t: input.tenantId,
              operation: input.operationId,
              feature: input.feature,
              estimate: input.estimateMicro
            })
    if (error || !data)
      return {
        ok: false as const,
        // Only the allowance check means "cap reached"; other check
        // violations (no active package, bad request) are setup problems.
        code:
          error?.code === '23514' &&
          /allowance reached|budget exhausted/i.test(error.message ?? '')
            ? ('cap_reached' as const)
            : ('ledger_unavailable' as const)
      }
    return { ok: true as const, reservationId: data }
  }

  async settle(input: Parameters<BudgetLedger['settle']>[0]) {
    if (
      input.budgetGroup &&
      (!input.tenantId || !validGroup(input.budgetGroup))
    )
      throw new Error('A design budget requires its workspace and identity')
    const actual = Math.max(0, Math.ceil(input.actualMicro))
    if (input.report) {
      const { error } =
        input.budgetGroup && input.tenantId
          ? await this.rpc('settle_reference_design_usage_report', {
              t: input.tenantId,
              design: input.budgetGroup.id,
              reservation: input.reservationId,
              actual,
              report: input.report
            })
          : input.tenantId === null
            ? await this.rpc('settle_platform_ai_usage_report', {
                reservation: input.reservationId,
                actual,
                report: input.report
              })
            : await this.rpc('settle_ai_usage_report', {
                t: input.tenantId,
                reservation: input.reservationId,
                actual,
                report: input.report
              })
      if (!error) return
      // Expand/migrate compatibility only: a deployment running before its
      // new wrappers exist still settles the cap. It remains unclassified
      // in reporting. Never replay a timeout, validation or permission error.
      if (!['PGRST202', '42883'].includes(error.code ?? ''))
        throw new Error('AI usage could not be settled')
    }
    const { error } =
      input.budgetGroup && input.tenantId
        ? await this.rpc('settle_reference_design_usage', {
            t: input.tenantId,
            design: input.budgetGroup.id,
            reservation: input.reservationId,
            actual
          })
        : input.tenantId === null
          ? await this.rpc('settle_platform_ai_usage', {
              reservation: input.reservationId,
              actual
            })
          : await this.rpc('settle_ai_usage', {
              t: input.tenantId,
              reservation: input.reservationId,
              actual
            })
    if (error) throw new Error('AI usage could not be settled')
  }
}
