// @vitest-environment node
import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import {
  MetaError,
  type MetaAdAccount,
  type MetaClient
} from '@/lib/providers/meta-ads'
import { finishMetaSignIn } from './sign-in'

const state = 'a'.repeat(43)

function database(
  over: Record<string, { data?: unknown; error?: unknown }> = {}
) {
  const calls: { name: string; args: Record<string, unknown> }[] = []
  const db = {
    rpc: vi.fn(async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args })
      const answer = over[name] ?? {
        data: name === 'consume_meta_oauth' ? true : 'job-1',
        error: null
      }
      return { data: answer.data ?? null, error: answer.error ?? null }
    })
  }
  return { db: db as never, calls }
}

const client = (
  accounts: MetaAdAccount[] = [
    { id: '111', name: 'Cedar Lane', currency: 'USD', active: true }
  ]
) =>
  ({
    exchange: vi.fn(async () => ({
      token: 'long-token-0000000000',
      expiresAt: '2027-02-06T00:00:00.000Z'
    })),
    me: vi.fn(async () => ({ id: '42' })),
    adAccounts: vi.fn(async () => accounts),
    ads: vi.fn()
  }) as unknown as MetaClient

const input = (over: Partial<Parameters<typeof finishMetaSignIn>[0]> = {}) => {
  const { db, calls } = database()
  return {
    calls,
    args: {
      db,
      client: client(),
      tenantId: 't-1',
      userId: 'u-1',
      state,
      cookie: state,
      code: 'code-1',
      cancelled: false,
      redirectUri: 'https://app.example/api/v1/meta-ads/callback',
      ...over
    }
  }
}

describe('finishing the owner’s Meta sign-in', () => {
  it('keeps the token and picks the only active ad account, which starts a read', async () => {
    const { args, calls } = input()
    expect(await finishMetaSignIn(args)).toBe('meta-connected')
    expect(calls.map((c) => c.name)).toEqual([
      'consume_meta_oauth',
      'save_meta_connection',
      'choose_meta_ad_account'
    ])
    expect(calls[0]!.args.state_hash).toBe(
      createHash('sha256').update(state).digest('hex')
    )
    expect(calls[1]!.args).toEqual({
      t: 't-1',
      actor: 'u-1',
      meta_user: '42',
      token: 'long-token-0000000000',
      expires: '2027-02-06T00:00:00.000Z'
    })
    expect(calls[2]!.args).toMatchObject({
      account: '111',
      account_name: 'Cedar Lane',
      account_currency: 'USD'
    })
  })

  it('asks which account with more than one, and says when there is none', async () => {
    const two = [
      { id: '1', name: 'A', currency: null, active: true },
      { id: '2', name: 'B', currency: null, active: true }
    ]
    expect(await finishMetaSignIn(input({ client: client(two) }).args)).toBe(
      'meta-choose'
    )
    expect(
      await finishMetaSignIn(
        input({
          client: client([
            { id: '3', name: 'C', currency: null, active: false }
          ])
        }).args
      )
    ).toBe('meta-no-accounts')
  })

  it('refuses a state that does not match the cookie or the database, before any call to Meta', async () => {
    const meta = client()
    const { args, calls } = input({ client: meta, cookie: 'b'.repeat(43) })
    expect(await finishMetaSignIn(args)).toBe('meta-failed')
    expect(calls).toEqual([])
    expect(await finishMetaSignIn({ ...args, cookie: null })).toBe(
      'meta-failed'
    )
    const used = database({ consume_meta_oauth: { data: false } })
    expect(
      await finishMetaSignIn({ ...input({ client: meta }).args, db: used.db })
    ).toBe('meta-failed')
    expect(meta.exchange).not.toHaveBeenCalled()
  })

  it('says cancelled when the owner said no on Facebook', async () => {
    const { args } = input({ cancelled: true, code: null })
    expect(await finishMetaSignIn(args)).toBe('meta-cancelled')
  })

  it('fails quietly when Meta refuses the code', async () => {
    const meta = client()
    vi.mocked(meta.exchange).mockRejectedValue(new MetaError('refused'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { args, calls } = input({ client: meta })
    expect(await finishMetaSignIn(args)).toBe('meta-failed')
    expect(calls.map((c) => c.name)).toEqual(['consume_meta_oauth'])
  })
})
