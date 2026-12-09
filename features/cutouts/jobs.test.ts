// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('server-only', () => ({}))
const service = vi.hoisted(() => ({ createServiceClient: vi.fn() }))
vi.mock('@/lib/supabase/service', () => service)
const library = vi.hoisted(() => ({ readPhotoLibrary: vi.fn() }))
vi.mock('@/features/brand/onboarding/photo-library', () => library)
import { GET, POST } from '@/app/api/internal/cutouts/route'
import { cutoutJobs, finishCutout, queueMissingCutouts } from './jobs'
import { readCutouts, readEmailCutouts } from './store'

const job = '11111111-1111-4111-8111-111111111111'
const lease = '22222222-2222-4222-8222-222222222222'
const cutout = '33333333-3333-4333-8333-333333333333'
const tenant = '44444444-4444-4444-8444-444444444444'
const photo = 'https://cdn.cedarlane-store.com/files/bottle.jpg'

type Options = {
  jobs?: number
  source?: string | null
  rpcError?: Partial<Record<string, string>>
  rows?: Record<string, unknown>[]
  queueAnswers?: (string | null)[]
  signFails?: boolean
  linkFails?: 'all' | string
}

function database(options: Options = {}) {
  let left = options.jobs ?? 1
  const answers = [...(options.queueAnswers ?? [])]
  const calls: { name: string; args: Record<string, unknown> }[] = []
  const rows = options.rows ?? []
  return {
    calls,
    rpc: vi.fn(async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args })
      const failing = options.rpcError?.[name]
      if (failing) return { data: null, error: { code: failing, message: 'x' } }
      if (name === 'claim_platform_job')
        return left-- > 0
          ? {
              data: [{ id: job, lease_token: lease, subject_key: cutout }],
              error: null
            }
          : { data: [], error: null }
      if (name === 'queue_product_cutout')
        return { data: answers.length ? answers.shift() : cutout, error: null }
      return { data: null, error: null }
    }),
    from: (table: string) => {
      expect(['platform_jobs', 'catalog_status', 'product_cutouts']).toContain(
        table
      )
      const result =
        table === 'catalog_status'
          ? { data: [{ tenant_id: tenant }], error: null }
          : table === 'platform_jobs'
            ? { data: null, count: 3, error: null }
            : { data: rows, error: null }
      const query: Record<string, unknown> = {
        select: () => query,
        eq: () => query,
        in: () => query,
        not: () => query,
        lte: () => query,
        order: () => query,
        limit: () => query,
        maybeSingle: async () => ({
          data:
            options.source === null
              ? null
              : {
                  id: cutout,
                  source_url: options.source ?? photo,
                  state: 'queued'
                },
          error: null
        }),
        then: (resolve: (value: unknown) => unknown) => resolve(result)
      }
      return query
    },
    storage: {
      from: (bucket: string) => ({
        createSignedUploadUrl: async (path: string) =>
          options.signFails
            ? { data: null, error: { message: 'x' } }
            : {
                data: {
                  signedUrl: `https://db.test/upload/${bucket}/${path}?token=t`
                },
                error: null
              },
        createSignedUrls: async (paths: string[]) =>
          options.linkFails === 'all'
            ? { data: null, error: { message: 'x' } }
            : {
                data: paths.map((path) =>
                  path === options.linkFails
                    ? { path, signedUrl: null, error: 'Object not found' }
                    : {
                        path,
                        signedUrl: `https://db.test/sign/${bucket}/${path}?token=t`,
                        error: null
                      }
                ),
                error: null
              }
      })
    }
  }
}

type Db = Parameters<typeof cutoutJobs>[0]
const as = (db: ReturnType<typeof database>) => db as unknown as Db
const named = (db: ReturnType<typeof database>, name: string) =>
  db.calls.filter((c) => c.name === name)

describe('queueMissingCutouts', () => {
  it('queues product photos that have no cut-out yet, once each', async () => {
    library.readPhotoLibrary.mockResolvedValue([
      { kind: 'product', url: photo, productId: 'p1' },
      { kind: 'product', url: `${photo}?width=800`, productId: 'p1' },
      { kind: 'lifestyle', url: 'https://cdn.cedarlane-store.com/l.jpg' },
      { kind: 'product', url: 'http://cdn.cedarlane-store.com/plain.jpg' },
      { kind: 'product', url: 'https://cdn.cedarlane-store.com/files/b.png' }
    ])
    const db = database()
    expect(await queueMissingCutouts(as(db))).toBe(2)
    const asked = named(db, 'queue_product_cutout')
    expect(asked.map((c) => c.args.source_url)).toEqual([
      photo,
      'https://cdn.cedarlane-store.com/files/b.png'
    ])
    expect(asked[0]!.args).toMatchObject({ t: tenant, product: 'p1' })
  })

  it('stops for a workspace that has as many cut-outs as it may', async () => {
    library.readPhotoLibrary.mockResolvedValue([
      { kind: 'product', url: photo, productId: null },
      { kind: 'product', url: 'https://cdn.cedarlane-store.com/files/b.png' }
    ])
    const db = database({ queueAnswers: [null] })
    expect(await queueMissingCutouts(as(db))).toBe(0)
    expect(named(db, 'queue_product_cutout')).toHaveLength(1)
  })

  it('one workspace failing queues nothing and does not throw', async () => {
    library.readPhotoLibrary.mockRejectedValue(new Error('x'))
    expect(await queueMissingCutouts(as(database()))).toBe(0)
  })
})

describe('cutoutJobs', () => {
  it('hands out the photo and a signed upload link for its one path', async () => {
    const db = database()
    expect(await cutoutJobs(as(db))).toEqual([
      {
        job,
        lease,
        photo,
        upload: `https://db.test/upload/product-cutouts/cut/${cutout}.png?token=t`
      }
    ])
  })

  it('fails a photo whose address no longer passes, never hands it out', async () => {
    const db = database({ source: 'http://10.0.0.1/a.jpg' })
    expect(await cutoutJobs(as(db))).toEqual([])
    expect(named(db, 'fail_product_cutout')[0]!.args).toEqual({
      job,
      lease,
      failure: 'not_a_photo'
    })
  })

  it('fails the attempt when the upload link cannot be signed', async () => {
    const db = database({ signFails: true })
    expect(await cutoutJobs(as(db))).toEqual([])
    expect(named(db, 'fail_product_cutout')[0]!.args.failure).toBe(
      'upload_failed'
    )
  })

  it('returns nothing when no job waits', async () => {
    expect(await cutoutJobs(as(database({ jobs: 0 })))).toEqual([])
  })
})

describe('finishCutout', () => {
  const done = { job, lease, width: 400, height: 900, bytes: 12_345 }

  it('records a cut-out', async () => {
    const db = database()
    expect(await finishCutout(as(db), done)).toEqual({ ok: true, made: true })
    expect(named(db, 'record_product_cutout')[0]!.args).toEqual(done)
  })

  it('a report that does not match the stored picture fails the attempt', async () => {
    const db = database({ rpcError: { record_product_cutout: '23514' } })
    expect(await finishCutout(as(db), done)).toEqual({
      ok: true,
      made: false
    })
    expect(named(db, 'fail_product_cutout')[0]!.args.failure).toBe(
      'upload_failed'
    )
  })

  it('a lost lease is reported, not hidden', async () => {
    const db = database({ rpcError: { record_product_cutout: 'PT409' } })
    expect(await finishCutout(as(db), done)).toEqual({
      ok: false,
      code: 'PT409'
    })
  })

  it('records why a photo was not cut out', async () => {
    const db = database()
    expect(
      await finishCutout(as(db), { job, lease, failure: 'no_subject' })
    ).toEqual({ ok: true, made: false })
    expect(named(db, 'fail_product_cutout')[0]!.args.failure).toBe('no_subject')
  })
})

describe('readCutouts', () => {
  it('gives finished cut-outs a link and counts the rest', async () => {
    const db = database({
      rows: [
        {
          id: 'a',
          source_url: photo,
          product_id: 'p1',
          state: 'done',
          path: 'cut/a.png'
        },
        { id: 'b', source_url: photo, state: 'queued', path: null },
        { id: 'c', source_url: photo, state: 'failed', path: null }
      ]
    })
    expect(await readCutouts(as(db), tenant)).toEqual({
      images: [
        {
          id: 'a',
          url: 'https://db.test/sign/product-cutouts/cut/a.png?token=t',
          productId: 'p1',
          source: photo
        }
      ],
      waiting: 1,
      failed: 1
    })
  })
})

describe('readEmailCutouts (IMG-CUT-002)', () => {
  it('gives each product its newest finished cut-out, with a link and its size', async () => {
    const row = (id: string, product: string | null, width = 374) => ({
      product_id: product,
      source_key: `key-${id}`,
      path: `cut/${id}.png`,
      width,
      height: 913
    })
    const db = database({
      // Newest first, as the query orders them.
      rows: [
        row('new', 'p1', 400),
        row('old', 'p1'),
        row('b', 'p2'),
        row('c', null)
      ]
    })
    expect(await readEmailCutouts(as(db), tenant)).toEqual([
      {
        productId: 'p1',
        sourceKey: 'key-new',
        image: 'https://db.test/sign/product-cutouts/cut/new.png?token=t',
        width: 400,
        height: 913
      },
      {
        productId: 'p2',
        sourceKey: 'key-b',
        image: 'https://db.test/sign/product-cutouts/cut/b.png?token=t',
        width: 374,
        height: 913
      }
    ])
    expect(await readEmailCutouts(as(database()), tenant)).toEqual([])
  })

  it('leaves out a cut-out whose link cannot be made, and fails loudly when none can', async () => {
    const row = (id: string, product: string) => ({
      product_id: product,
      source_key: `key-${id}`,
      path: `cut/${id}.png`,
      width: 374,
      height: 913
    })
    const rows = [row('a', 'p1'), row('b', 'p2')]
    const some = await readEmailCutouts(
      as(database({ rows, linkFails: 'cut/a.png' })),
      tenant
    )
    expect(some.map((c) => c.productId)).toEqual(['p2'])
    await expect(
      readEmailCutouts(as(database({ rows, linkFails: 'all' })), tenant)
    ).rejects.toBeTruthy()
  })
})

describe('the cut-outs route', () => {
  const secret = 's'.repeat(40)
  beforeEach(() => {
    vi.stubEnv('CRON_SECRET', secret)
    library.readPhotoLibrary.mockResolvedValue([])
  })
  afterEach(() => vi.unstubAllEnvs())
  const request = (path: string, init: { body?: string; key?: string } = {}) =>
    new NextRequest(`https://app.test/api/internal/cutouts${path}`, {
      method: init.body === undefined ? 'GET' : 'POST',
      headers: { authorization: `Bearer ${init.key ?? secret}` },
      body: init.body
    })

  it('refuses a caller without the secret', async () => {
    service.createServiceClient.mockReturnValue(database())
    expect((await GET(request('', { key: 'wrong' }))).status).toBe(401)
    expect((await POST(request('', { body: '{}', key: 'wrong' }))).status).toBe(
      401
    )
  })

  it('peek says how many wait and claims nothing', async () => {
    const db = database()
    service.createServiceClient.mockReturnValue(db)
    const response = await GET(request('?peek=1'))
    expect(await response.json()).toEqual({ waiting: 3, queued: 0 })
    expect(named(db, 'claim_platform_job')).toHaveLength(0)
  })

  it('hands out a job', async () => {
    service.createServiceClient.mockReturnValue(database())
    const body = await (await GET(request(''))).json()
    expect(body.jobs).toHaveLength(1)
  })

  it('records a result and refuses anything else', async () => {
    const db = database()
    service.createServiceClient.mockReturnValue(db)
    const ok = await POST(
      request('', {
        body: JSON.stringify({ job, lease, width: 400, height: 900, bytes: 9 })
      })
    )
    expect(ok.status).toBe(200)
    for (const body of [
      'not json',
      JSON.stringify({ job, lease, width: 4000, height: 900, bytes: 9 }),
      JSON.stringify({ job, lease, failure: 'timeout' }),
      JSON.stringify({ job, lease, failure: 'failed', extra: 1 })
    ])
      expect((await POST(request('', { body }))).status).toBe(400)
    expect(named(db, 'record_product_cutout')).toHaveLength(1)
  })

  it('answers 409 when the lease is gone', async () => {
    service.createServiceClient.mockReturnValue(
      database({ rpcError: { fail_product_cutout: 'PT409' } })
    )
    const response = await POST(
      request('', { body: JSON.stringify({ job, lease, failure: 'failed' }) })
    )
    expect(response.status).toBe(409)
  })
})
