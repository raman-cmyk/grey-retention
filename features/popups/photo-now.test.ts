import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => null }))
vi.mock('@/lib/env/server', () => ({
  getServerEnvironment: () => ({ ADAPTER_MODE: 'fake' })
}))
import {
  checkPhotosNow,
  forgetPhotoTries,
  measureShapesNow,
  nowLimits,
  quickWaitSeconds,
  rankPhotosWithAi
} from './photo-now'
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

beforeEach(() => {
  vi.clearAllMocks()
  forgetPhotoTries()
})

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
    // The quick check never uses a try: the photo goes back with a short
    // wait, and the scheduled sweep checks it properly.
    expect(rpc).toHaveBeenCalledWith(
      'release_photo_check',
      expect.objectContaining({
        address: at('b'),
        code: 'quick_model_failed',
        delay_seconds: quickWaitSeconds
      })
    )
    expect(rpc).not.toHaveBeenCalledWith('fail_photo_check', expect.anything())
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

  it('a slow or broken fetch never uses a try, and a slow check does not hold the page', async () => {
    const { db, rpc } = database([at('a'), at('b')])
    let finish: () => void = () => {}
    const check: PhotoChecker = vi.fn(async ({ url }) => {
      if (url === at('a')) return { ok: false as const, code: 'fetch_timeout' }
      await new Promise<void>((resolve) => {
        finish = resolve
      })
      return { ok: true as const, check: look, by: 'model' as const }
    })
    const started = Date.now()
    const found = await checkPhotosNow(tenant, [at('a'), at('b')], {
      db,
      checker: { check, mode: 'model' },
      budgetMs: 50
    })
    expect(Date.now() - started).toBeLessThan(1_000)
    expect(found.size).toBe(0)
    expect(rpc).toHaveBeenCalledWith(
      'release_photo_check',
      expect.objectContaining({ address: at('a'), code: 'quick_fetch_timeout' })
    )
    expect(rpc).not.toHaveBeenCalledWith('fail_photo_check', expect.anything())
    // The slow one still finishes and is stored after the response.
    finish()
    await vi.waitFor(() =>
      expect(rpc).toHaveBeenCalledWith(
        'finish_photo_check',
        expect.objectContaining({ address: at('b') })
      )
    )
  })

  it('does not try the same photos again on every page load', async () => {
    const { db, rpc } = database([at('a')])
    const check: PhotoChecker = vi.fn(async () => ({
      ok: false as const,
      code: 'fetch_timeout'
    }))
    await checkPhotosNow(tenant, [at('a')], {
      db,
      checker: { check, mode: 'model' }
    })
    await checkPhotosNow(tenant, [at('a')], {
      db,
      checker: { check, mode: 'model' }
    })
    expect(
      rpc.mock.calls.filter((c) => c[0] === 'claim_named_photo_checks')
    ).toHaveLength(1)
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
    // Too little time left: no ranking call at all.
    expect(
      await rankPhotosWithAi(
        tenant,
        [at('a'), at('b')],
        { slot: 'tall', brandName: 'Sample Store', colors: [], product: null },
        { budgetMs: nowLimits.minRankMs - 1 }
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

describe('measuring photo shapes on the spot (POP-IMG-102)', () => {
  it('fetches the original’s 512-pixel copy, judges it without AI and stores the answers', async () => {
    const { db, rpc } = database([])
    const flat = new Uint8Array(6_000)
    flat.set([
      0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 2, 0, 2, 0, 0x03, 0x01, 0x22,
      0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01
    ])
    const fetcher = {
      fetch: vi.fn(async (url: string) =>
        url.includes('broken')
          ? { ok: false as const, failure: 'timeout' as const }
          : { ok: true as const, bytes: flat }
      )
    }
    // The store's address is a 300-pixel copy: the original is measured.
    const shop = 'https://cdn.shopify.com/s/files/1/box_300x.jpg?v=2'
    const found = await measureShapesNow(
      tenant,
      [shop, 'https://cdn.example.com/broken.jpg'],
      { db, fetcher: fetcher as never }
    )
    expect(fetcher.fetch.mock.calls[0]![0]).toBe(
      'https://cdn.shopify.com/s/files/1/box.jpg?v=2&width=512'
    )
    // A JPEG that compresses well is never called an icon on the server:
    // unknown, left to the browser.
    expect([...found]).toEqual([[shop, null]])
    expect(rpc).toHaveBeenCalledWith('record_photo_shapes', {
      t: tenant,
      shapes: [
        {
          url: shop,
          shape: null,
          reason: 'unsure',
          width: 512,
          height: 512
        }
      ]
    })
  })

  it('without real adapters judges by the name, and never measures the same photo twice in a row', async () => {
    const { db, rpc } = database([])
    const found = await measureShapesNow(
      tenant,
      [at('shipping-protection-icon'), at('linen-shirt')],
      { db, fetcher: null }
    )
    expect(found.get(at('shipping-protection-icon'))).toBe('icon')
    expect(found.get(at('linen-shirt'))).toBe('photo')
    await measureShapesNow(tenant, [at('linen-shirt')], { db, fetcher: null })
    expect(
      rpc.mock.calls.filter((c) => c[0] === 'record_photo_shapes')
    ).toHaveLength(1)
  })
})
