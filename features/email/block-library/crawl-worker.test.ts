// @vitest-environment node
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const work = vi.hoisted(() => ({
  assets: vi.fn(),
  blueprints: vi.fn(),
  finishBlueprint: vi.fn(),
  allowed: vi.fn(),
  measure: vi.fn(),
  check: vi.fn(),
  blocks: vi.fn(),
  finishBlocks: vi.fn()
}))
vi.mock('@/features/competitors/inbox/assets', () => ({
  keepInboxImages: work.assets
}))
vi.mock('@/features/competitors/inbox/image-fetch', () => ({
  liveImageFetcher: {},
  sampleImageFetcher: {}
}))
vi.mock('@/features/competitors/inbox/blueprints', () => ({
  blueprintJobs: work.blueprints,
  finishBlueprint: work.finishBlueprint
}))
vi.mock('@/features/competitors/inbox/observer-access', () => ({
  observerAllowed: work.allowed
}))
vi.mock('@/features/email/design-engine/stored', () => ({
  measureForStorage: work.measure,
  ENGINE_VERSION: 'engine'
}))
vi.mock('@/features/email/design-engine/blocks', () => ({
  checkBlock: work.check
}))
vi.mock('./jobs', () => ({
  blockJobs: work.blocks,
  finishBlocks: work.finishBlocks
}))
import { runLibraryCrawl } from './crawl-worker'
const id = '00000000-0000-4000-8000-000000000001',
  token = '00000000-0000-4000-8000-000000000002',
  message = '00000000-0000-4000-8000-000000000003'
const source = {
  inbox_message_id: message,
  external_id: 'msg:safe',
  synthetic: false
}
const job = {
  job: id,
  lease: token,
  html: 'https://stored.example/html',
  images: [],
  engine: 'engine',
  checks: [{ ordinal: 1, blueprint: {} }]
}
function fixture(steps: unknown[], active = true) {
  const rpc = vi.fn(async (fn: string) => ({
    error: null,
    data:
      fn === 'claim_library_crawl'
        ? active
          ? { id, token }
          : null
        : fn === 'library_crawl_allowed_sources'
          ? [source]
          : fn === 'library_crawl_step'
            ? (steps.shift() ?? null)
            : null
  }))
  const close = vi.fn(async () => {}),
    browser = vi.fn(async () => ({ close }) as never)
  return { db: { rpc } as never, rpc, browser, close }
}
beforeEach(() => {
  work.allowed.mockImplementation(async (v) => v)
  work.assets.mockResolvedValue({})
  work.blueprints.mockResolvedValue({ jobs: [job] })
  work.finishBlueprint.mockResolvedValue({ ok: true })
  work.measure.mockResolvedValue({ ok: true, blueprint: { sections: [] } })
  work.blocks.mockResolvedValue({ jobs: [job] })
  work.check.mockResolvedValue({ pass: true })
  work.finishBlocks.mockResolvedValue({ ok: true })
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('<p>Saved email</p>'))
  )
})
afterEach(() => {
  vi.resetAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
describe('durable library crawl', () => {
  it('does nothing without an owner-requested active run', async () => {
    const f = fixture([], false)
    expect(await runLibraryCrawl(f.db, { browser: f.browser })).toEqual({
      ran: false,
      processed: 0
    })
    expect(f.browser).not.toHaveBeenCalled()
    expect(work.assets).not.toHaveBeenCalled()
  })
  it('prepares only the selected email and does not launch Chromium for assets', async () => {
    const f = fixture([{ message, stage: 'inbox.assets' }])
    await runLibraryCrawl(f.db, { browser: f.browser })
    expect(work.assets.mock.calls[0]?.[3]).toBe(message)
    expect(f.browser).not.toHaveBeenCalled()
    expect(f.rpc).toHaveBeenCalledWith('library_crawl_step', {
      run: id,
      worker: token,
      allowed: [message]
    })
    expect(f.rpc).toHaveBeenLastCalledWith('release_library_crawl', {
      run: id,
      worker: token,
      failure: null
    })
  })
  it('fails closed when current source approval cannot be read', async () => {
    work.allowed.mockRejectedValueOnce(Error('unavailable'))
    const f = fixture([{ message, stage: 'inbox.assets' }])
    await runLibraryCrawl(f.db, { browser: f.browser })
    expect(work.assets).not.toHaveBeenCalled()
    expect(f.rpc).toHaveBeenLastCalledWith('release_library_crawl', {
      run: id,
      worker: token,
      failure: 'crawl_interrupted'
    })
  })
  it('excludes withdrawn sources from the durable run', async () => {
    work.allowed.mockResolvedValueOnce([])
    const f = fixture([])
    await runLibraryCrawl(f.db, { browser: f.browser })
    expect(f.rpc).toHaveBeenCalledWith('library_crawl_step', {
      run: id,
      worker: token,
      allowed: []
    })
  })
  it('uses saved HTML and the existing blueprint and block quality gates', async () => {
    const f = fixture([
      { message, stage: 'inbox.blueprint' },
      { message, stage: 'design.blocks' }
    ])
    await runLibraryCrawl(f.db, { browser: f.browser })
    expect(work.blueprints).toHaveBeenCalledWith(f.db, 'engine', message)
    expect(work.measure).toHaveBeenCalled()
    expect(work.blocks).toHaveBeenCalledWith(f.db, 'engine', message)
    expect(work.finishBlocks).toHaveBeenCalledWith(f.db, {
      job: id,
      lease: token,
      engine: 'engine',
      checks: [{ ordinal: 1, pass: true }]
    })
    expect(f.browser).toHaveBeenCalledTimes(1)
    expect(f.close).toHaveBeenCalledTimes(1)
  })
  it('hands unreadable saved HTML back for bounded queue retries', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(Error('network'))
    const f = fixture([{ message, stage: 'inbox.blueprint' }])
    await runLibraryCrawl(f.db, { browser: f.browser })
    expect(work.finishBlueprint).toHaveBeenCalledWith(f.db, {
      job: id,
      lease: token,
      retry: 'html_unreadable'
    })
  })
  it('keeps rejected layouts failed rather than making them usable', async () => {
    work.check.mockResolvedValueOnce({
      pass: false,
      failure: 'not_alike',
      problems: ['shape']
    })
    const f = fixture([{ message, stage: 'design.blocks' }])
    await runLibraryCrawl(f.db, { browser: f.browser })
    expect(work.finishBlocks).toHaveBeenCalledWith(f.db, {
      job: id,
      lease: token,
      engine: 'engine',
      checks: [{ ordinal: 1, pass: false, failure: 'not_alike' }]
    })
  })
  it('releases a mid-email batch when its remaining time is spent', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(1000000)
    work.blocks.mockImplementationOnce(async () => {
      vi.setSystemTime(1170000)
      return { jobs: [job] }
    })
    const f = fixture([{ message, stage: 'design.blocks' }])
    await runLibraryCrawl(f.db, { browser: f.browser })
    expect(work.check).not.toHaveBeenCalled()
    expect(work.finishBlocks).toHaveBeenCalledWith(f.db, {
      job: id,
      lease: token,
      release: 'run_budget'
    })
  })
})
