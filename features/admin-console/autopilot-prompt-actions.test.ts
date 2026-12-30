// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  context: vi.fn(),
  rpc: vi.fn(),
  library: vi.fn()
}))
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`)
  }
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: m.context
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc: m.rpc })
}))
vi.mock('@/features/autopilot-prompts/read', () => ({
  readPromptLibrary: m.library
}))
import {
  originalCards,
  promptLibrary
} from '@/features/autopilot-prompts/library'
import {
  resetAutopilotPrompt,
  saveAutopilotPrompt
} from './autopilot-prompt-actions'

const story = originalCards.get('strategy-story')!
const form = (change: Record<string, string> = {}) => {
  const f = new FormData()
  for (const [key, value] of Object.entries({
    key: 'strategy-story',
    expected: '0',
    card: JSON.stringify(story),
    ...change
  }))
    f.set(key, value)
  return f
}

beforeEach(() => {
  vi.resetAllMocks()
  m.context.mockResolvedValue({ kind: 'admin', adminRole: 'super_admin' })
  m.rpc.mockResolvedValue({ data: 1, error: null })
  m.library.mockResolvedValue(promptLibrary())
})

describe('saving an Autopilot prompt', () => {
  it('saves the checked card over the version the admin opened', async () => {
    expect(await saveAutopilotPrompt({}, form({ expected: '3' }))).toEqual({
      message: 'Saved. Autopilot follows it from its next plan.'
    })
    expect(m.rpc).toHaveBeenCalledWith('admin_save_autopilot_prompt', {
      prompt: 'strategy-story',
      card: story,
      expected: 3
    })
  })

  it('a plain admin and a broken card change nothing', async () => {
    m.context.mockResolvedValue({ kind: 'admin', adminRole: 'admin' })
    expect(await saveAutopilotPrompt({}, form())).toHaveProperty('error')
    expect(await resetAutopilotPrompt({}, form())).toHaveProperty('error')
    m.context.mockResolvedValue({ kind: 'admin', adminRole: 'super_admin' })
    for (const card of ['no', '{}', JSON.stringify({ ...story, text: '' })])
      expect(await saveAutopilotPrompt({}, form({ card }))).toHaveProperty(
        'error'
      )
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('refuses a strategy for an industry that is gone', async () => {
    const card = JSON.stringify({ ...story, industries: ['own-gone'] })
    expect((await saveAutopilotPrompt({}, form({ card }))).error).toMatch(
      /industries was deleted/
    )
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('says so when it changed in another window', async () => {
    m.rpc.mockResolvedValue({
      error: { code: 'PT409', message: 'Autopilot prompt changed' }
    })
    expect((await saveAutopilotPrompt({}, form())).error).toMatch(
      /changed since you opened it/
    )
  })

  it('a new one opens on its own page, a deleted one goes back to the list', async () => {
    await expect(
      saveAutopilotPrompt({}, form({ key: 'own-1' }))
    ).rejects.toThrow('redirect:/admin/autopilot/own-1')
    await expect(
      resetAutopilotPrompt({}, form({ key: 'own-1', expected: '1' }))
    ).rejects.toThrow(/redirect:\/admin\/autopilot$/)
    expect(await resetAutopilotPrompt({}, form({ expected: '1' }))).toEqual({
      message: 'The prompt is back to its original.'
    })
  })
})
