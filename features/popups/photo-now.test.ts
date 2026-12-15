import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => null }))
import { checkPhotosNow, nowLimits, rankPhotosWithAi } from './photo-now'
import type { PhotoChecker } from './photo-check-worker'

const tenant = '00000000-0000-4000-8000-000000000101'
const at = (n: string) => `https://cdn.example.com/${n}.jpg`
const look = {
  hasText: false,
  textCoverage: 0,
  type: 'lifestyle' as const,
  hasBadgesOrArrows: false,
  hasWatermark: false,
  focalX: 0.5,
  focalY: 0.5
}

function database(claimed: string[]) {
  const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
    if (fn === 'claim_named_photo_checks')
      return {
        data: claimed
          .filter((u) => (args.addresses as string[]).includes(u))
          .map((url) => ({
            tenant_id: tenant,
            url,
            lease_token: `lease-${url}`,
            attempts: 1
          })),
        error: null
      }
    return { data: null, error: null }
  })
  return { db: { rpc } as never, rpc }
}

beforeEach(() => vi.clearAllMocks())

describe('checks on the spot (POP-IMG-101)', () => {
  it('checks the named photos side by side and stores each answer once', async () => {
    const { db, rpc } = database([at('a'), at('b')])
    const check: PhotoChecker = vi.fn(async ({ url }) =>
      url === at('a')
        ? { ok: true as const, check: look, by: 'model' as const }
        : { ok: false as const, code: 'model_failed' }
    )
    const found = await checkPhotosNow(tenant, [at('a'), at('b'), at('c')], {
      db,
      checker: { check, mode: 'model' }
    })
    expect(rpc).toHaveBeenCalledWith('claim_named_photo_checks', {
      t: tenant,
      addresses: [at('a'), at('b'), at('c')]
    })
    expect([...found.keys()]).toEqual([at('a')])
    expect(rpc).toHaveBeenCalledWith(
      'finish_photo_check',
      expect.objectContaining({ address: at('a'), lease: `lease-${at('a')}` })
    )
    // The photo's own failure uses its try, as in the sweep.
    expect(rpc).toHaveBeenCalledWith(
      'fail_photo_check',
      expect.objectContaining({ address: at('b'), code: 'model_failed' })
    )
  })

  it('gives a photo back without using its try when the AI is out of budget or rate limited', async () => {
    const { db, rpc } = database([at('a')])
    const check: PhotoChecker = vi.fn(async () => ({
      ok: false as const,
      code: 'ai_cap_reached',
      wait: { scope: 'tenant' as const, delaySeconds: 3600 }
    }))
    const found = await checkPhotosNow(tenant, [at('a')], {
      db,
      checker: { check, mode: 'model' }
    })
    expect(found.size).toBe(0)
    expect(rpc).toHaveBeenCalledWith(
      'release_photo_check',
      expect.objectContaining({ address: at('a'), delay_seconds: 3600 })
    )
    expect(rpc).not.toHaveBeenCalledWith('fail_photo_check', expect.anything())
  })

  it('checks nothing without a vision model, and at most eight photos', async () => {
    const { db, rpc } = database([at('a')])
    expect(
      (await checkPhotosNow(tenant, [at('a')], { db, checker: null })).size
    ).toBe(0)
    expect(rpc).not.toHaveBeenCalled()
    const many = Array.from({ length: 12 }, (_, i) => at(`p${i}`))
    await checkPhotosNow(tenant, many, {
      db,
      checker: { check: vi.fn(), mode: 'model' }
    })
    expect(
      (rpc.mock.calls[0]![1] as { addresses: string[] }).addresses
    ).toHaveLength(nowLimits.photos)
  })

  it('ranks with the AI only with a real vision model', async () => {
    expect(
      await rankPhotosWithAi(
        tenant,
        [at('a'), at('b')],
        { slot: 'tall', brandName: 'Sample Store', colors: [], product: null },
        { env: { AI_DEFAULT_PROVIDER: 'fake' } as unknown as NodeJS.ProcessEnv }
      )
    ).toBeNull()
    expect(
      await rankPhotosWithAi(tenant, [at('a')], {
        slot: 'tall',
        brandName: 'Sample Store',
        colors: [],
        product: null
      })
    ).toBeNull()
  })
})
