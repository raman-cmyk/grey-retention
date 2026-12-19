// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  auth: vi.fn(),
  db: vi.fn(),
  service: vi.fn(),
  after: vi.fn(),
  worker: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: m.auth
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: m.db }))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: m.service }))
vi.mock('next/server', () => ({ after: m.after }))
vi.mock('./worker', () => ({ runGrosTurn: m.worker }))
import { askAssistant } from './agent-action'
import { unpackQuestion } from './message-context'
const id = '00000000-0000-4000-8000-000000000101'
const input = {
  chat: null,
  campaign: null,
  request: id,
  question: 'What was LTV for the last two months?'
}
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('AUTH_MODE', 'supabase')
  m.auth.mockResolvedValue({ kind: 'client', tenantId: id, userId: id })
})
describe('durable GROS turn admission', () => {
  it('atomically binds uploaded files through the authenticated admission command', async () => {
    const rpc = vi
      .fn()
      .mockResolvedValue({ data: { id, chat: id }, error: null })
    m.db.mockResolvedValue({ rpc })
    await askAssistant({ ...input, attachments: [id] })
    expect(rpc).toHaveBeenCalledWith(
      'begin_gros_turn_with_files',
      expect.objectContaining({ t: id, files: [id], request: id })
    )
    expect(m.after).toHaveBeenCalledOnce()
  })
  it('saves before scheduling work and scopes all authority to the authenticated tenant', async () => {
    const rpc = vi
      .fn()
      .mockResolvedValue({ data: { id, chat: id }, error: null })
    m.db.mockResolvedValue({ rpc })
    expect(await askAssistant(input)).toEqual({ chat: id, turn: id })
    expect(rpc).toHaveBeenCalledWith(
      'begin_gros_turn',
      expect.objectContaining({ t: id, request: id, question: input.question })
    )
    expect(m.after).toHaveBeenCalledTimes(1)
    expect(m.worker).not.toHaveBeenCalled()
  })
  it('saves the human question and separate workflow context in the same turn', async () => {
    const rpc = vi
      .fn()
      .mockResolvedValue({ data: { id, chat: id }, error: null })
    m.db.mockResolvedValue({ rpc })
    const context = 'Planned day: 2026-12-25. Keep the audience unchanged.'
    await askAssistant({ ...input, context })
    expect(unpackQuestion(rpc.mock.calls[0]![1].question)).toEqual({
      message: input.question,
      context
    })
  })
  it('does not start paid work if privacy checks or persistence fail', async () => {
    m.db.mockResolvedValue({
      rpc: vi.fn().mockResolvedValue({ data: null, error: { code: '42501' } })
    })
    expect(await askAssistant({ ...input, chat: id })).toHaveProperty('error')
    expect(m.after).not.toHaveBeenCalled()
    expect(m.service).not.toHaveBeenCalled()
  })
  it('authenticates and validates before accessing saved or provider data', async () => {
    expect(await askAssistant({ ...input, question: '' })).toHaveProperty(
      'error'
    )
    expect(m.auth).toHaveBeenCalledWith('client')
    expect(m.db).not.toHaveBeenCalled()
  })
})
