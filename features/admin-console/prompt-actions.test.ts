import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
class Redirected extends Error {}
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Redirected(to)
  }
}))
const jar = vi.hoisted(() => ({
  set: vi.fn(),
  delete: vi.fn(),
  get: vi.fn()
}))
vi.mock('next/headers', () => ({ cookies: async () => jar }))
const auth = vi.hoisted(() => ({ requireRequestContext: vi.fn() }))
const supabase = vi.hoisted(() => ({ createClient: vi.fn() }))
vi.mock('@/features/auth/application/request-context', () => ({
  ...auth,
  activeTenantCookieName: 'gr-active-tenant'
}))
vi.mock('@/lib/supabase/server', () => supabase)
vi.mock('@/lib/env/server', () => ({
  getServerEnvironment: () => ({ AUTH_MODE: 'supabase' })
}))

vi.mock('./tiers', () => ({
  tierModels: () =>
    (['label', 'copy', 'plan', 'review'] as const).map((tier) => ({
      tier,
      provider: 'gemini',
      model: 'm',
      setting: 's',
      ready: tier !== 'review'
    }))
}))

import { savePrompt, usePrompt } from './actions'
import { agentEntries, agentEntry, editableAgent } from './agents'

const form = (values: Record<string, string>) => {
  const data = new FormData()
  for (const [k, v] of Object.entries(values)) data.set(k, v)
  const entry = agentEntry(values.agent)
  if (entry && !('codeVersion' in values))
    data.set('codeVersion', entry.codeVersion)
  return data
}
const words = 'Check the email against the brand book, strictly.'

let rpc: ReturnType<typeof vi.fn>
beforeEach(() => {
  auth.requireRequestContext.mockResolvedValue({
    kind: 'admin',
    adminRole: 'super_admin'
  })
  rpc = vi.fn(async () => ({ data: 3, error: null }))
  supabase.createClient.mockResolvedValue({ rpc })
})
afterEach(() => vi.clearAllMocks())

describe('the agent list (ADM-PROMPTS)', () => {
  it('has each run name once, and all registered prompt templates are editable', () => {
    const keys = agentEntries.map((a) => a.key)
    expect(new Set(keys).size).toBe(keys.length)
    expect(editableAgent('brand-inspector')?.codeVersion).toBe(
      agentEntry('brand-inspector')?.codeVersion
    )
    expect(editableAgent('copywriter')?.instructions).toContain(
      'marketing email'
    )
    expect(editableAgent('letter-writer')?.instructions).toContain(
      'personal email'
    )
    // Retired agents (the design studio, D28, and the old rewrite worker)
    // never run, so they have no prompt to edit.
    for (const retired of [
      'art-director',
      'section-designer',
      'design-critic',
      'design-critic-email',
      'visual-inspector',
      'email-rewriter'
    ])
      expect(agentEntry(retired)).toBeNull()
    expect(editableAgent('nobody')).toBeNull()
    for (const a of agentEntries.filter((e) => !e.locked)) {
      expect(a.instructions?.length).toBeGreaterThanOrEqual(20)
      // The database keeps code versions up to 30 letters (the run log
      // adds "~e<n>" and keeps 40).
      expect(a.codeVersion.length).toBeLessThanOrEqual(30)
    }
  })
})

describe('savePrompt (ADM-PROMPTS)', () => {
  it('saves against the code version and puts the edit in use', async () => {
    const agent = agentEntry('brand-inspector')!
    const answer = await savePrompt(
      {},
      form({
        agent: 'brand-inspector',
        instructions: `  ${words}\r\nLine two.  `,
        purpose: 'plan',
        note: ' Stricter '
      })
    )
    expect(answer.message).toMatch(/^Saved as version 3\./)
    expect(rpc).toHaveBeenCalledWith('admin_save_prompt', {
      agent_name: 'brand-inspector',
      code_version: agent.codeVersion,
      instructions: `${words}\nLine two.`,
      purpose: 'plan',
      note: 'Stricter',
      shown: null
    })
  })

  it('sends the version the page showed in use, and refuses a bad one', async () => {
    const shown = '00000000-0000-4000-8000-0000000000c1'
    await savePrompt(
      {},
      form({ agent: 'brand-inspector', instructions: words, shown })
    )
    expect(rpc).toHaveBeenCalledWith(
      'admin_save_prompt',
      expect.objectContaining({ shown })
    )
    expect(
      await savePrompt(
        {},
        form({ agent: 'brand-inspector', instructions: words, shown: 'x' })
      )
    ).toEqual({ error: 'Reload the page and try again.' })
  })

  it('refuses a tier for agents whose tier is set per call, and a tier that cannot run', async () => {
    expect(
      (
        await savePrompt(
          {},
          form({
            agent: 'section-tagger',
            instructions: words,
            purpose: 'plan'
          })
        )
      ).error
    ).toMatch(/set in code for each call/)
    expect(
      (
        await savePrompt(
          {},
          form({
            agent: 'brand-inspector',
            instructions: words,
            purpose: 'review'
          })
        )
      ).error
    ).toMatch(/not in the price list/)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('says when another admin changed it first', async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'PT409', message: 'Prompt changed elsewhere' }
    })
    expect(
      await savePrompt(
        {},
        form({ agent: 'brand-inspector', instructions: words })
      )
    ).toEqual({
      error: 'This changed in another window. Reload the page and try again.'
    })
  })

  it('keeps the agent tier and no note when left empty', async () => {
    await savePrompt(
      {},
      form({ agent: 'section-tagger', instructions: words, purpose: '' })
    )
    expect(rpc).toHaveBeenCalledWith(
      'admin_save_prompt',
      expect.objectContaining({ purpose: null, note: null })
    )
  })

  it('refuses unknown prompts, short text and unknown tiers', async () => {
    expect(
      await savePrompt({}, form({ agent: 'nobody', instructions: words }))
    ).toEqual({ error: 'This agent cannot be edited here.' })
    expect(
      (
        await savePrompt(
          {},
          form({ agent: 'section-tagger', instructions: 'short' })
        )
      ).error
    ).toMatch(/at least 20/)
    expect(
      (
        await savePrompt(
          {},
          form({
            agent: 'section-tagger',
            instructions: words,
            purpose: 'huge'
          })
        )
      ).error
    ).toBe('Choose a model tier.')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('saves a dynamic writer against the current code and refuses a stale editor', async () => {
    const current = agentEntry('copywriter')!
    const first = form({ agent: 'copywriter', instructions: words })
    expect((await savePrompt({}, first)).message).toContain('Saved as version')
    expect(rpc).toHaveBeenCalledWith(
      'admin_save_prompt',
      expect.objectContaining({
        agent_name: 'copywriter',
        code_version: current.codeVersion
      })
    )
    rpc.mockClear()
    const stale = form({
      agent: 'copywriter',
      instructions: words,
      codeVersion: 'outdated'
    })
    expect((await savePrompt({}, stale)).error).toMatch(/Reload/)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('says when only a super admin may save', async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: '42501', message: 'Super admin required' }
    })
    expect(
      await savePrompt(
        {},
        form({ agent: 'section-tagger', instructions: words, purpose: '' })
      )
    ).toEqual({ error: 'Only a super admin can do this.' })
  })
})

describe('usePrompt (ADM-PROMPTS)', () => {
  const version = '00000000-0000-4000-8000-0000000000b1'
  it('uses a saved version, or the code with no version', async () => {
    expect(
      (await usePrompt({}, form({ agent: 'section-tagger', version }))).message
    ).toBe('The Section tagger now uses this version (from its next run).')
    expect(rpc).toHaveBeenLastCalledWith('admin_use_prompt', {
      agent_name: 'section-tagger',
      version,
      shown: null
    })
    expect(
      (await usePrompt({}, form({ agent: 'section-tagger', version: '' })))
        .message
    ).toBe('The Section tagger now uses the instructions in code again.')
    expect(rpc).toHaveBeenLastCalledWith('admin_use_prompt', {
      agent_name: 'section-tagger',
      version: null,
      shown: null
    })
  })

  it('refuses a bad version id and a gone version', async () => {
    expect(
      await usePrompt({}, form({ agent: 'section-tagger', version: 'x' }))
    ).toEqual({ error: 'Reload the page and try again.' })
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'PT409', message: 'Version unavailable' }
    })
    expect(
      await usePrompt({}, form({ agent: 'section-tagger', version }))
    ).toEqual({ error: 'This is no longer here. Reload the page.' })
  })
})
