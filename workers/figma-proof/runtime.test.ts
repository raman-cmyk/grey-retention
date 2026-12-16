// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import { options, discover } from './preflight.mjs'
import { invoke } from './run-stage.mjs'
describe('zero-inference Claude Code command boundary', () => {
  it('refreshes a stale negative connection cache once without a model call', async () => {
    const reconnectMcpServer = vi.fn(async () => {}),
      close = vi.fn(),
      mcpServerStatus = vi
        .fn()
        .mockResolvedValueOnce([{ name: 'figma', status: 'needs-auth' }])
        .mockResolvedValue([
          { name: 'figma', status: 'connected', tools: [{ name: 'use_figma' }] }
        ]),
      queryFn = vi.fn(() => ({ reconnectMcpServer, close, mcpServerStatus }))
    expect(
      await discover('/tmp/gros-clone-preflight-test', queryFn)
    ).toMatchObject({ status: 'connected', tools: ['use_figma'] })
    expect(reconnectMcpServer).toHaveBeenCalledTimes(1)
    expect(close).toHaveBeenCalled()
  })
  it('clears provider and hosting secrets rather than inheriting the parent environment', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'not-a-real-key')
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'not-a-real-secret')
    vi.stubEnv('CLAUDE_CODE_OAUTH_TOKEN', 'not-a-real-token')
    vi.stubEnv('USER', 'fixture-operator')
    vi.stubEnv('LOGNAME', 'fixture-operator')
    try {
      const env = options('/private/proof').env
      expect(env.ANTHROPIC_API_KEY).toBeUndefined()
      expect(env.SUPABASE_SERVICE_ROLE_KEY).toBeUndefined()
      expect(env.CLAUDE_CODE_OAUTH_TOKEN).toBeUndefined()
      expect(env.CLAUDE_CONFIG_DIR).toBe('/private/proof/claude')
      expect(env.USER).toBe('fixture-operator')
      expect(env.LOGNAME).toBe('fixture-operator')
    } finally {
      vi.unstubAllEnvs()
    }
  })
  it.each([0.01, undefined, null])(
    'rejects nonzero or unknown runtime usage %s',
    async (cost) => {
      const close = vi.fn()
      const fake = () => ({
        close,
        async *[Symbol.asyncIterator]() {
          yield { type: 'result', subtype: 'success', total_cost_usd: cost }
        }
      })
      await expect(invoke('/private/proof', 'tools', fake)).rejects.toThrow(
        'unexpected_model_usage'
      )
      expect(close).toHaveBeenCalled()
    }
  )
  it('uses a fixed registered command, not arbitrary model text', async () => {
    const close = vi.fn(),
      mock = vi.fn((input: unknown) => ({
        input,
        close,
        async *[Symbol.asyncIterator]() {
          yield {
            type: 'result',
            subtype: 'success',
            total_cost_usd: 0,
            result: 'ready',
            session_id: 'fixture-session'
          }
        }
      }))
    expect(await invoke('/private/proof', 'tools', mock)).toMatchObject({
      costUsd: 0,
      runtimeSessionId: 'fixture-session'
    })
    expect(mock.mock.calls[0]?.[0]).toMatchObject({
      prompt: '/gros-figma-tools',
      options: { tools: [], strictMcpConfig: true, settingSources: [] }
    })
    await expect(
      invoke('/private/proof', 'write arbitrary prompt', mock)
    ).rejects.toThrow('unknown_command')
  })
})
