// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
// The JS workflow uses the same TypeScript document compiler as GROS.
import { workflow } from './workflow.mjs'
import sample from './sample.json'
describe('resumable end-to-end proof workflow', () => {
  it('does not repeat paid-credit or write stages once the workflow passed', async () => {
    const perform = vi.fn(),
      checkpoint = vi.fn(),
      save = vi.fn()
    const state = {
      version: 1,
      id: sample.id,
      next: 8,
      fileKey: 'fixture-file',
      frames: []
    }
    expect(
      await workflow(state, sample, perform, checkpoint, save)
    ).toMatchObject({ passed: true, claudeCostUsd: 0 })
    expect(perform).not.toHaveBeenCalled()
  })
  it('refuses ambiguous plans and preserves the current phase', async () => {
    const state = { version: 1, id: sample.id, next: 0 },
      checkpoint = vi.fn()
    const perform = vi.fn().mockResolvedValue({
      execution: { costUsd: 0 },
      provider: {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              whoami: {
                plans: [
                  { key: 'a', seat: 'Full', tier: 'pro' },
                  { key: 'b', seat: 'Full', tier: 'pro' }
                ]
              }
            })
          }
        ]
      }
    })
    await expect(
      workflow(state, sample, perform, checkpoint, vi.fn())
    ).rejects.toThrow('select_professional_full_plan')
    expect(state.next).toBe(0)
    expect(checkpoint).not.toHaveBeenCalled()
  })
  it('does not advance after provider failure or unexpected model usage', async () => {
    const state = { version: 1, id: sample.id, next: 0 }
    await expect(
      workflow(
        state,
        sample,
        vi
          .fn()
          .mockResolvedValue({ execution: { costUsd: 0.01 }, provider: {} }),
        vi.fn(),
        vi.fn()
      )
    ).rejects.toThrow('unexpected_model_usage')
    expect(state.next).toBe(0)
  })
})
