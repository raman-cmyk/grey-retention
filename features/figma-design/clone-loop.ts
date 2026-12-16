import { z } from 'zod'
import {
  assertQualityCoverage,
  cloneEngineVersion,
  cloneLimits,
  imageDigest,
  repairPlanSchema,
  type RepairPlan,
  type SectionMetrics,
  type SectionReview,
  type WholeReview
} from './clone-quality'

type SavedStage = {
  digest: string
  state: 'started' | 'complete'
  output?: unknown
}
export type CloneCheckpoint = {
  version: typeof cloneEngineVersion
  fingerprint: string
  stages: Record<string, SavedStage>
}
export class CloneStageYield extends Error {
  constructor() {
    super('clone_stage_yield')
    this.name = 'CloneStageYield'
  }
}
/** A write-ahead checkpoint, not a retry wrapper. The caller saves under the live tenant/job lease. */
export class CloneStages {
  readonly state: CloneCheckpoint
  private saving: Promise<void> = Promise.resolve()
  private fresh = 0
  private readonly save: (state: CloneCheckpoint) => Promise<void>
  private readonly maxFreshStages: number
  constructor(
    fingerprint: string,
    previous: unknown,
    save: (state: CloneCheckpoint) => Promise<void>,
    maxFreshStages = Infinity
  ) {
    this.save = save
    this.maxFreshStages = maxFreshStages
    const parsed = z
      .object({
        version: z.literal(cloneEngineVersion),
        fingerprint: z.string(),
        stages: z.record(
          z.string(),
          z.object({
            digest: z.string(),
            state: z.enum(['started', 'complete']),
            output: z.unknown().optional()
          })
        )
      })
      .safeParse(previous)
    this.state =
      parsed.success && parsed.data.fingerprint === fingerprint
        ? structuredClone(parsed.data)
        : { version: cloneEngineVersion, fingerprint, stages: {} }
  }
  private async flush() {
    const snapshot = structuredClone(this.state)
    this.saving = this.saving.then(() => this.save(snapshot))
    await this.saving
  }
  async run<O>(
    key: string,
    input: unknown,
    output: z.ZodType<O>,
    execute: () => Promise<O>
  ) {
    const digest = imageDigest(Buffer.from(JSON.stringify(input)))
    const previous = this.state.stages[key]
    if (previous) {
      if (previous.digest !== digest)
        throw Error('clone_stage_input_changed:' + key)
      if (previous.state !== 'complete')
        throw Error('clone_stage_requires_reconciliation:' + key)
      return output.parse(previous.output)
    }
    if (this.fresh >= this.maxFreshStages) throw new CloneStageYield()
    this.fresh++
    this.state.stages[key] = { digest, state: 'started' }
    await this.flush() // No external work if persisting its intent fails.
    const value = output.parse(await execute())
    this.state.stages[key] = { digest, state: 'complete', output: value }
    await this.flush()
    return value
  }
}

export async function cloneParallel<I, O>(
  items: readonly I[],
  execute: (item: I, index: number) => Promise<O>
) {
  const results: O[] = []
  for (let at = 0; at < items.length; at += cloneLimits.concurrency) {
    const batch = await Promise.allSettled(
      items
        .slice(at, at + cloneLimits.concurrency)
        .map((item, index) => execute(item, at + index))
    )
    // Every started sibling finishes/checkpoints before surfacing a failure.
    const failed = batch.find((r) => r.status === 'rejected')
    if (failed?.status === 'rejected') throw failed.reason
    results.push(...batch.map((r) => (r as PromiseFulfilledResult<O>).value))
  }
  return results
}

export function validateRepairPlan(
  raw: RepairPlan,
  input: {
    round: number
    failed: readonly SectionReview[]
    history: readonly RepairPlan[]
  }
) {
  const plan = repairPlanSchema.parse(raw)
  if (plan.round !== input.round) throw Error('clone_repair_round_mismatch')
  const sections = new Map(input.failed.map((r) => [r.sectionId, r]))
  const tickets = new Set<string>()
  for (const ticket of plan.tickets) {
    const section = sections.get(ticket.sectionId)
    if (!section || tickets.has(ticket.ticketId))
      throw Error('clone_repair_invalid_ticket')
    tickets.add(ticket.ticketId)
    if (
      ticket.defectIds.some((id) => !section.defects.some((d) => d.id === id))
    )
      throw Error('clone_repair_unknown_defect')
    if (
      ticket.elementIds.some(
        (id) => !section.defects.some((d) => d.elementId === id)
      )
    )
      throw Error('clone_repair_unknown_element')
    const prior = input.history
      .flatMap((p) => p.tickets)
      .filter(
        (t) =>
          t.sectionId === ticket.sectionId &&
          t.elementIds.some((id) => ticket.elementIds.includes(id))
      )
    if (
      ticket.agent !== 'HUMAN' &&
      (prior.length >= 2 ||
        prior.some(
          (t) =>
            t.agent === ticket.agent && t.instruction === ticket.instruction
        ))
    )
      throw Error('clone_repair_repeated_ticket')
  }
  if (
    new Set(plan.rebuildSections).size !== plan.rebuildSections.length ||
    plan.rebuildSections.some((id) => !sections.has(id))
  )
    throw Error('clone_repair_changed_passing_section')
  for (const section of input.failed) {
    const issues = section.defects.filter((d) => d.severity !== 'minor')
    for (const defect of issues)
      if (
        !plan.tickets.some(
          (t) =>
            t.sectionId === section.sectionId && t.defectIds.includes(defect.id)
        ) &&
        !plan.escalations.some((e) => e.sectionId === section.sectionId)
      )
        throw Error('clone_repair_unhandled_defect')
  }
  if (plan.escalations.some((e) => !sections.has(e.sectionId)))
    throw Error('clone_repair_unknown_escalation')
  return plan
}

export type CloneRound = {
  metrics: SectionMetrics[]
  reviews: SectionReview[]
  whole: WholeReview
}
/** Real rendering/review and durable stage adapters are injected; test fakes never select production readiness. */
export async function runCloneReviewLoop(input: {
  sectionIds: string[]
  review: (
    round: number,
    changedSections: string[],
    previous: CloneRound | null
  ) => Promise<CloneRound>
  planRepairs: (
    round: number,
    failed: SectionReview[],
    history: RepairPlan[]
  ) => Promise<RepairPlan>
  repair: (plan: RepairPlan) => Promise<void>
}) {
  if (
    !input.sectionIds.length ||
    new Set(input.sectionIds).size !== input.sectionIds.length
  )
    throw Error('clone_invalid_section_inventory')
  const history: RepairPlan[] = []
  let changed = [...input.sectionIds],
    previous: CloneRound | null = null
  for (let round = 0; round <= cloneLimits.repairRounds; round++) {
    const actual = await input.review(round, changed, previous)
    const quality = assertQualityCoverage(
      input.sectionIds,
      actual.metrics,
      actual.reviews,
      actual.whole
    )
    if (quality.pass)
      return { status: 'passed' as const, round, quality, history }
    if (round === cloneLimits.repairRounds)
      return { status: 'blocked' as const, round, quality, history }
    // Code failures cannot disappear because the vision model said PASS.
    const failed = actual.reviews
      .filter(
        (r) =>
          !quality.sections.find((s) => s.sectionId === r.sectionId)?.pass ||
          actual.whole.issues.some(
            (i) => i.sectionId === r.sectionId && i.severity !== 'minor'
          )
      )
      .map((r) => {
        const evidence = quality.sections.find(
          (s) => s.sectionId === r.sectionId
        )!.reasons
        const whole = actual.whole.issues
          .filter((i) => i.sectionId === r.sectionId && i.severity !== 'minor')
          .map((i) => i.issue)
        return {
          ...r,
          verdict: 'FAIL' as const,
          defects: [
            ...r.defects,
            ...[...evidence, ...whole].map((reason, index) => ({
              id: `code-${round}-${r.sectionId}-${index}`,
              elementId: null,
              layerId: null,
              category: 'evidence' as const,
              severity: 'major' as const,
              evidence: reason,
              expected: 'Verified reference fidelity',
              actual: reason
            }))
          ]
        }
      })
    if (!failed.length)
      return { status: 'blocked' as const, round, quality, history }
    const plan = validateRepairPlan(
      await input.planRepairs(round + 1, failed, history),
      { round: round + 1, failed, history }
    )
    history.push(plan)
    if (
      plan.escalations.length ||
      plan.tickets.some((t) => t.agent === 'HUMAN') ||
      !plan.rebuildSections.length
    )
      return { status: 'blocked' as const, round, quality, history }
    const repairSections = new Set(
      plan.tickets.filter((t) => t.agent !== 'HUMAN').map((t) => t.sectionId)
    )
    if ([...repairSections].some((id) => !plan.rebuildSections.includes(id)))
      throw Error('clone_repair_missing_rebuild')
    await input.repair(plan)
    changed = plan.rebuildSections
    previous = actual
  }
  throw Error('clone_unreachable_round')
}
