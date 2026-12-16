// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import {
  CloneStageYield,
  CloneStages,
  cloneParallel,
  runCloneReviewLoop,
  validateRepairPlan,
  type CloneCheckpoint
} from './clone-loop'
import { metric, review, whole } from './clone-fixtures'
import type { RepairPlan, SectionReview } from './clone-quality'
const failed = (): SectionReview => ({
  ...review(),
  verdict: 'FAIL',
  defects: [
    {
      id: 'd1',
      elementId: 'headline',
      layerId: 'L1',
      category: 'text_fit',
      severity: 'major',
      evidence: 'Two lines became three.',
      expected: 'Two lines',
      actual: 'Three lines'
    }
  ]
})
const plan = (): RepairPlan => ({
  round: 1,
  tickets: [
    {
      ticketId: 't1',
      agent: 'COPY_FITTER',
      sectionId: 's1',
      elementIds: ['headline'],
      defectIds: ['d1'],
      rootCause: 'Copy is too long',
      instruction: 'Rewrite in two lines without changing font or box.',
      doneWhen: 'Measured line count is two'
    }
  ],
  rebuildSections: ['s1'],
  escalations: []
})
describe('resumable clone engine execution', () => {
  it('yields a bounded request without leaving an unstarted stage uncertain', async () => {
    const stages = new CloneStages('bounded', null, async () => {}, 1)
    await stages.run('first', {}, z.string(), async () => 'saved')
    const next = vi.fn(async () => 'not-run')
    await expect(
      stages.run('second', {}, z.string(), next)
    ).rejects.toBeInstanceOf(CloneStageYield)
    expect(stages.state.stages.second).toBeUndefined()
    expect(next).not.toHaveBeenCalled()
  })
  it('writes intent first and never repeats an uncertain external call', async () => {
    let state: CloneCheckpoint | undefined
    const save = async (s: CloneCheckpoint) => {
      state = structuredClone(s)
    }
    const stages = new CloneStages('source-digest', null, save)
    const execute = vi.fn(async () => {
      expect(state?.stages.a.state).toBe('started')
      throw Error('timeout')
    })
    await expect(stages.run('a', {}, z.string(), execute)).rejects.toThrow(
      'timeout'
    )
    const recovered = new CloneStages('source-digest', state, save)
    await expect(recovered.run('a', {}, z.string(), execute)).rejects.toThrow(
      'reconciliation'
    )
    expect(execute).toHaveBeenCalledTimes(1)
  })
  it('reuses saved output and refuses changed inputs', async () => {
    let state: CloneCheckpoint | undefined
    const save = async (s: CloneCheckpoint) => {
      state = s
    }
    const execute = vi.fn(async () => 'saved')
    await new CloneStages('same', null, save).run(
      'a',
      { revision: 1 },
      z.string(),
      execute
    )
    const recovered = new CloneStages('same', state, save)
    expect(await recovered.run('a', { revision: 1 }, z.string(), execute)).toBe(
      'saved'
    )
    await expect(
      recovered.run('a', { revision: 2 }, z.string(), execute)
    ).rejects.toThrow('input_changed')
    expect(execute).toHaveBeenCalledTimes(1)
  })
  it('does no external work if saving its intent loses the lease', async () => {
    const execute = vi.fn(async () => 'bad')
    await expect(
      new CloneStages('same', null, async () => {
        throw Error('lost_lease')
      }).run('a', {}, z.string(), execute)
    ).rejects.toThrow('lost_lease')
    expect(execute).not.toHaveBeenCalled()
  })
  it('bounds concurrency and finishes started siblings before surfacing a failure', async () => {
    let active = 0,
      peak = 0,
      completed = 0
    await expect(
      cloneParallel([0, 1, 2, 3], async (n) => {
        active++
        peak = Math.max(peak, active)
        await new Promise((resolve) => setTimeout(resolve, 5))
        active--
        completed++
        if (n === 1) throw Error('one-failed')
        return n
      })
    ).rejects.toThrow('one-failed')
    expect(peak).toBe(3)
    expect(completed).toBe(3)
  })
  it('rejects repairs to passing sections and repeated instructions', () => {
    const p = plan()
    expect(() =>
      validateRepairPlan(
        { ...p, rebuildSections: ['s2'] },
        { round: 1, failed: [failed()], history: [] }
      )
    ).toThrow('passing_section')
    expect(() =>
      validateRepairPlan(p, { round: 1, failed: [failed()], history: [p] })
    ).toThrow('repeated_ticket')
    expect(() =>
      validateRepairPlan(
        { ...p, tickets: [] },
        { round: 1, failed: [failed()], history: [] }
      )
    ).toThrow('unhandled_defect')
  })
  it('does not mark exhausted or escalated repairs ready', async () => {
    const r = failed()
    const result = await runCloneReviewLoop({
      sectionIds: ['s1'],
      review: async () => ({ metrics: [metric()], reviews: [r], whole }),
      planRepairs: async (round, rejected) => ({
        round,
        tickets: [],
        rebuildSections: [],
        escalations: [
          { sectionId: rejected[0].sectionId, reason: 'Missing source asset' }
        ]
      }),
      repair: vi.fn()
    })
    expect(result.status).toBe('blocked')
  })
})
