// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const f = vi.hoisted(() => ({
  ask: vi.fn(),
  read: vi.fn(),
  finish: vi.fn(),
  defer: vi.fn(),
  enqueue: vi.fn(),
  align: vi.fn()
}))
vi.mock('@/features/intelligence/live', () => ({
  inboxTagging: () => ({ ask: f.ask, pictures: true })
}))
vi.mock('./data', () => ({
  readCatalogItem: f.read,
  finishCatalog: f.finish,
  deferCatalog: f.defer,
  enqueueCatalog: f.enqueue,
  alignBrandNiche: f.align
}))
import { runCatalogQueue } from './worker'
import type { CatalogDb } from './data'
import { emailCatalogClassifier } from './agent'
import { emptyCatalogLabels } from './contracts'

const job = '00000000-0000-4000-8000-000000000001'
const lease = '00000000-0000-4000-8000-000000000002'
const subject = '00000000-0000-4000-8000-000000000003'
const label = {
  brand: 'Example',
  industry: 'skincare',
  niche: 'barrier repair',
  emailType: 'collection',
  angle: 'product_benefit',
  offerType: 'none',
  season: 'summer',
  summary: 'A collection of balms for dry skin.',
  keywords: ['Balm', 'Dry skin', 'balm'],
  confidence: 0.9
}

function dbWithUpload() {
  const rpc = vi
    .fn()
    .mockResolvedValue({ data: [], error: null })
    .mockResolvedValueOnce({
      data: [{ id: job, lease_token: lease, subject_key: subject }],
      error: null
    })
  const source = [
    '<html><head><title>Summer balms</title></head>',
    '<body><p>Find our balm for dry skin.</p></body></html>'
  ].join('')
  const download = vi.fn().mockResolvedValue({ data: new Blob([source]) })
  return {
    rpc,
    storage: { from: () => ({ download }) }
  } as unknown as CatalogDb
}

beforeEach(() => {
  vi.resetAllMocks()
  f.read.mockResolvedValue({
    id: subject,
    kind: 'upload',
    title: 'example.html',
    source_path: 'originals/example',
    source_data: { name: 'example.html' }
  })
})

it('finishes a deleted entry without downloading or labelling it', async () => {
  f.read.mockResolvedValue({
    id: subject,
    kind: 'upload',
    deleted_at: '2026-12-26T05:00:00Z'
  })
  const db = dbWithUpload()
  await runCatalogQueue(db)
  expect(f.ask).not.toHaveBeenCalled()
  expect(f.finish).not.toHaveBeenCalled()
  expect(db.rpc).toHaveBeenCalledWith('finish_platform_job', {
    job,
    lease,
    outcome: { skipped: 'deleted', review: 'deleted' }
  })
})

it('labels a real uploaded email with the catalog prompt and saves ranked, unique keywords', async () => {
  f.ask.mockResolvedValue({
    ok: true,
    content: label,
    provider: 'gemini',
    model: 'fixture'
  })
  await expect(runCatalogQueue(dbWithUpload())).resolves.toEqual({
    processed: 1,
    deferred: false
  })
  expect(f.ask).toHaveBeenCalledExactlyOnceWith(
    emailCatalogClassifier,
    expect.objectContaining({
      subject: 'Summer balms',
      text: 'Find our balm for dry skin.'
    }),
    expect.objectContaining({ tier: 'label' })
  )
  expect(f.finish).toHaveBeenCalledExactlyOnceWith(
    expect.anything(),
    expect.objectContaining({
      job,
      lease,
      labels: {
        ...emptyCatalogLabels,
        ...label,
        keywords: ['balm', 'dry skin']
      }
    })
  ) // ADM-EMAIL-CATALOG-003: the brand's emails then share one niche.
  expect(f.align).toHaveBeenCalledExactlyOnceWith(
    expect.anything(),
    label.brand
  )
})

it('defers a rate limited model instead of saving incomplete labels or continuing the queue', async () => {
  f.ask.mockResolvedValue({
    ok: false,
    code: 'rate_limited',
    retryAfterSeconds: 480
  })
  await expect(runCatalogQueue(dbWithUpload())).resolves.toEqual({
    processed: 1,
    deferred: true
  })
  expect(f.finish).not.toHaveBeenCalled()
  expect(f.defer).toHaveBeenCalledExactlyOnceWith(
    expect.anything(),
    job,
    lease,
    'ai_rate_limited',
    480
  )
})

it('saves a copy brief without aligning its brand and survives a failed alignment', async () => {
  f.ask.mockResolvedValue({
    ok: true,
    content: { ...label, isCopyBrief: true },
    provider: 'gemini',
    model: 'fixture'
  })
  await runCatalogQueue(dbWithUpload())
  expect(f.align).not.toHaveBeenCalled()

  vi.resetAllMocks()
  f.read.mockResolvedValue({
    id: subject,
    kind: 'upload',
    title: 'example.html',
    source_path: 'originals/example',
    source_data: { name: 'example.html' }
  })
  f.ask.mockResolvedValue({
    ok: true,
    content: label,
    provider: 'gemini',
    model: 'fixture'
  })
  f.align.mockRejectedValue(new Error('offline'))
  await expect(runCatalogQueue(dbWithUpload())).resolves.toEqual({
    processed: 1,
    deferred: false
  })
  expect(f.finish).toHaveBeenCalledOnce()
})
