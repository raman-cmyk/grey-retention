// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { catalogAdminEndpoint, catalogQueueEndpoint } from './contracts'

const f = vi.hoisted(() => ({
  crawl: vi.fn<(request: Request, mutate: boolean) => Promise<Response>>(
    async () => new Response('crawl')
  ),
  source: vi.fn<(request: Request) => Promise<Response>>(
    async () => new Response('source')
  ),
  intake: vi.fn<(request: Request) => Promise<Response>>(
    async () => new Response('intake')
  ),
  drain: vi.fn<(db: unknown) => Promise<void>>(async () => undefined),
  worker: vi.fn<(db: unknown) => Promise<{ processed: number }>>(async () => ({
    processed: 0
  })),
  token: vi.fn<(db: unknown, auth: string | null) => Promise<boolean>>(
    async (_db, auth) => auth === 'timer'
  ),
  arm: vi.fn<(db: unknown) => Promise<boolean>>(async () => true),
  after: vi.fn<(work: () => Promise<void>) => void>()
}))

vi.mock('server-only', () => ({}))
vi.mock('@/features/block-library/crawl-http', () => ({ adminCrawl: f.crawl }))
vi.mock('@/features/admin-email-catalog/source', () => ({
  readCatalogSource: f.source
}))
vi.mock('@/features/admin-email-catalog/http', () => ({
  submitCatalog: f.intake,
  drainCatalog: f.drain
}))
vi.mock('@/features/admin-email-catalog/schedule', () => ({
  consumeCatalogToken: f.token,
  ensureCatalogSchedule: f.arm
}))
vi.mock('@/features/block-library/crawl-worker', () => ({
  runLibraryCrawl: f.worker
}))
vi.mock('@/features/cron/gate', () => ({
  cronAuthorized: (auth: string) => auth === 'fixture'
}))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => ({}) }))
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: f.after
}))

import {
  GET as getAdmin,
  POST as postAdmin
} from '@/app/api/v1/admin/library-crawl/route'
import { GET as runInternal } from '@/app/api/internal/library-crawl/route'

const origin = 'https://gros.example'

describe('shared email library routes', () => {
  it('keeps existing crawler requests and routes catalog downloads and uploads separately', async () => {
    const old = new Request(origin + '/api/v1/admin/library-crawl')
    const file = new Request(origin + catalogAdminEndpoint + '&id=fixture')
    const upload = new Request(origin + catalogAdminEndpoint, {
      method: 'POST'
    })
    expect(await (await getAdmin(old)).text()).toBe('crawl')
    expect(f.crawl).toHaveBeenCalledWith(old, false)
    expect(await (await postAdmin(old)).text()).toBe('crawl')
    expect(f.crawl).toHaveBeenCalledWith(old, true)
    expect(await (await getAdmin(file)).text()).toBe('source')
    expect(f.source).toHaveBeenCalledWith(file)
    expect(await (await postAdmin(upload)).text()).toBe('intake')
    expect(f.intake).toHaveBeenCalledWith(upload)
  })

  it('requires cron auth for both lanes and runs only the requested queue', async () => {
    const target = origin + catalogQueueEndpoint
    expect((await runInternal(new Request(target))).status).toBe(401)
    expect(f.after).not.toHaveBeenCalled()
    const headers = { authorization: 'fixture' }
    expect((await runInternal(new Request(target, { headers }))).status).toBe(
      200
    )
    await f.after.mock.calls.at(-1)?.[0]()
    expect(f.drain).toHaveBeenCalledOnce()
    expect(f.worker).not.toHaveBeenCalled()

    const crawler = origin + '/api/internal/library-crawl'
    expect((await runInternal(new Request(crawler, { headers }))).status).toBe(
      200
    )
    await f.after.mock.calls.at(-1)?.[0]()
    expect(f.worker).toHaveBeenCalledOnce()
    expect(f.drain).toHaveBeenCalledOnce()
  })

  it('lets the timer token start labelling but never the crawler', async () => {
    f.drain.mockClear()
    f.after.mockClear()
    const headers = { authorization: 'timer' }
    const crawler = origin + '/api/internal/library-crawl'
    expect((await runInternal(new Request(crawler, { headers }))).status).toBe(
      401
    )
    expect(f.after).not.toHaveBeenCalled()
    const target = origin + catalogQueueEndpoint
    expect((await runInternal(new Request(target, { headers }))).status).toBe(
      200
    )
    await f.after.mock.calls.at(-1)?.[0]()
    expect(f.arm).toHaveBeenCalled()
    expect(f.drain).toHaveBeenCalledOnce()
  })
})
