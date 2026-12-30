import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  role: 'owner',
  rpc: vi.fn(),
  rows: [] as unknown[]
}))
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: async () => ({ tenantId: 't', tenantRole: mocks.role })
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: mocks.rpc,
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        order: () => chain,
        limit: async () => ({ data: mocks.rows, error: null })
      }
      return chain
    }
  })
}))
import { answerRuleOffer, removeRule, saveRule } from './actions'

const id = '00000000-0000-4000-8000-000000000001'
const form = (over: Record<string, string> = {}) => {
  const f = new FormData()
  for (const [k, v] of Object.entries({
    request: id,
    kind: 'dont',
    text: 'Never say “cheap”',
    ...over
  }))
    f.set(k, v)
  return f
}
const offer = {
  id,
  kind: 'dont' as const,
  rule: 'Never say “cheap”.',
  words: ['cheap'],
  said: 'please never say cheap again'
}
beforeEach(() => {
  mocks.role = 'owner'
  mocks.rows = []
  mocks.rpc.mockReset().mockResolvedValue({ data: id, error: null })
})

describe('the owner’s do’s and don’ts', () => {
  it('saves a rule with its quoted words blocked', async () => {
    expect((await saveRule({}, form())).message).toContain('Saved')
    expect(mocks.rpc).toHaveBeenCalledWith(
      'save_owner_rule',
      expect.objectContaining({
        t: 't',
        request: id,
        blocked: ['cheap'],
        keep: true
      })
    )
  })
  it('changes a rule and keeps the blocked words it still has', async () => {
    mocks.rows = [
      {
        id,
        kind: 'dont',
        rule: 'x',
        blocked_words: ['cheap', 'budget'],
        revision: 2
      }
    ]
    await saveRule({}, form({ rule: id, revision: '2', text: 'No cheap talk' }))
    expect(mocks.rpc).toHaveBeenCalledWith(
      'edit_owner_rule',
      expect.objectContaining({ expected_revision: 2, blocked: ['cheap'] })
    )
  })
  it('refuses a rule that is too short, before the database', async () => {
    expect((await saveRule({}, form({ text: 'no' }))).error).toContain('5 to')
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it('is the owner’s only', async () => {
    for (const role of ['staff', 'admin']) {
      mocks.role = role
      expect((await saveRule({}, form())).error).toContain('owner')
      expect((await removeRule({}, form())).error).toContain('owner')
      expect((await answerRuleOffer(offer, true)).error).toContain('owner')
    }
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it('says what to do when the database refuses', async () => {
    const refuse = (error: object) =>
      mocks.rpc.mockResolvedValue({ data: null, error })
    refuse({ code: 'PT409', details: 'too_many_rules' })
    expect((await saveRule({}, form())).error).toContain('40 rules')
    refuse({ code: 'PT409', details: 'stale' })
    expect(
      (await removeRule({}, form({ rule: id, revision: '1' }))).error
    ).toContain('another window')
    refuse({ code: 'XX000' })
    expect((await answerRuleOffer(offer, true)).error).toContain('Try again')
  })
  it('keeps an offered rule, or remembers his no', async () => {
    expect(await answerRuleOffer(offer, true)).toEqual({})
    expect(await answerRuleOffer(offer, false)).toEqual({})
    expect(mocks.rpc.mock.calls.map((c) => c[1].keep)).toEqual([true, false])
    // His exact words from the chat are never kept with the rule.
    expect(JSON.stringify(mocks.rpc.mock.calls)).not.toContain(offer.said)
    expect(
      (await answerRuleOffer({ ...offer, id: 'x' }, true)).error
    ).toBeTruthy()
  })
})
