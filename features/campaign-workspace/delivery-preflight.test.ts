// @vitest-environment node
import { beforeEach, describe, it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  store: vi.fn(),
  rules: vi.fn(),
  code: vi.fn(),
  copy: vi.fn(),
  hard: vi.fn(),
  remote: vi.fn(),
  edited: vi.fn(),
  window: vi.fn(),
  links: vi.fn(),
  audience: vi.fn()
}))
vi.mock('@/features/email-build/build', async () => ({
  ...(await vi.importActual('@/features/email-build/build')),
  codeWorksNow: m.code
}))
vi.mock('@/features/onboarding/store-source', () => ({
  ownStoreSource: () => ({ read: m.store })
}))
vi.mock('@/features/offers/source', () => ({
  SupabaseOfferSource: class {
    offers = m.rules
  }
}))
vi.mock('@/features/copy-qa/check', () => ({ checkCopy: m.copy }))
vi.mock('@/features/email-build/hard-checks', () => ({ hardProblems: m.hard }))
vi.mock('@/features/email-replica/campaign-checks', () => ({
  checkSendWindow: m.window,
  checkCampaignLinks: m.links
}))
vi.mock('@/lib/providers/klaviyo/draft-audience', () => ({
  assertDraftAudience: m.audience
}))
vi.mock('@/lib/providers/klaviyo/drafts', () => ({ readDraft: m.remote }))
vi.mock('@/features/klaviyo-push/shown', async () => ({
  ...(await vi.importActual('@/features/klaviyo-push/shown')),
  designEdited: m.edited
}))
import { buildDeliveryPreflight } from './delivery-preflight'
import { fingerprints } from '@/features/klaviyo-push/fingerprints'
import type { DeliveryDb, DeliveryJob } from './delivery-store'
import type { KlaviyoClient } from '@/lib/providers/klaviyo/client'
const id = '00000000-0000-4000-8000-000000000001'
const email = {
  sample: false,
  ai: false,
  name: 'Launch',
  subject: 'Our collection',
  preheader: 'Explore our collection',
  html: '<p>Our collection</p>',
  approach: 'A',
  copy: 'written',
  plannedSendAt: '2099-04-03T10:00:00Z',
  audienceId: 'Engaged90',
  productIds: ['one'],
  code: null as string | null,
  changes: []
}
const variations = [
  {
    id: 'V01',
    templateId: 'T01',
    subject: email.subject,
    preview: email.preheader
  }
]
const client = {} as KlaviyoClient
function fixture() {
  const source = {
    state: 'drafted',
    sample_draft: false,
    klaviyo_campaign_id: 'C01',
    email: { ...email }
  }
  const q: Record<string, unknown> = {
    maybeSingle: vi.fn(async () => ({ data: source, error: null }))
  }
  for (const name of ['select', 'eq']) q[name] = vi.fn(() => q)
  const db = { from: () => q } as unknown as DeliveryDb
  const job = {
    tenant_id: id,
    build_id: id,
    campaign_id: 'C01',
    message_id: 'M01',
    send_at: '2099-04-03T11:00:00Z',
    timezone: 'UTC',
    snapshot_email: { ...email },
    snapshot_push: {
      written: fingerprints(variations),
      shown: 'V01:T01:checked',
      checks: [{ pass: true }]
    }
  } as unknown as DeliveryJob
  return { source, db, job }
}
beforeEach(() => {
  vi.clearAllMocks()
  m.store.mockResolvedValue({
    sample: false,
    timezone: 'UTC',
    products: [{ id: 'one', title: 'Product', featurable: true }],
    facts: { bannedPhrases: [] },
    brand: { name: 'Example', site: 'https://example.test' }
  })
  m.rules.mockResolvedValue({ maxDiscountPercent: 10, codes: [] })
  m.code.mockResolvedValue('ok')
  m.copy.mockReturnValue({ pass: true })
  m.hard.mockReturnValue([])
  m.remote.mockResolvedValue({ status: 'draft', campaignId: 'C01', variations })
  m.edited.mockResolvedValue(false)
  m.audience.mockResolvedValue(undefined)
  m.links.mockResolvedValue(undefined)
  m.window.mockResolvedValue(client)
})
describe('fresh generated-email delivery checks', () => {
  it('rechecks current content, provider recipient binding, window and links for an explicit new send time', async () => {
    const s = fixture()
    await buildDeliveryPreflight(s.db, s.job, client)
    expect(m.audience).toHaveBeenCalledWith(
      client,
      'C01',
      'M01',
      'Engaged90',
      undefined
    )
    expect(m.window).toHaveBeenCalledWith(
      s.db,
      id,
      'UTC',
      s.job.send_at,
      'Engaged90',
      'M01'
    )
    expect(m.links).toHaveBeenCalledWith(email.html, 'https://example.test')
    // An add-on the email already features stays in it (ONB-202).
    expect(m.store).toHaveBeenCalledWith(id, { keep: ['one'] })
  })
  it('blocks sample content before reading sources', async () => {
    const s = fixture()
    s.job.snapshot_email = { ...email, sample: true }
    await expect(buildDeliveryPreflight(s.db, s.job, client)).rejects.toThrow(
      'Sample'
    )
    expect(m.store).not.toHaveBeenCalled()
  })
  it('blocks source edits after the snapshot was queued', async () => {
    const s = fixture()
    s.source.email.subject = 'Changed'
    await expect(buildDeliveryPreflight(s.db, s.job, client)).rejects.toThrow(
      'changed'
    )
    expect(m.remote).not.toHaveBeenCalled()
  })
  it('blocks a product removed from current feature eligibility', async () => {
    const s = fixture()
    m.store.mockResolvedValue({ sample: false, timezone: 'UTC', products: [] })
    await expect(buildDeliveryPreflight(s.db, s.job, client)).rejects.toThrow(
      'product'
    )
    expect(m.remote).not.toHaveBeenCalled()
  })
  it('blocks an expired or changed approved code', async () => {
    const s = fixture()
    s.job.snapshot_email = { ...email, code: 'SALE10' }
    s.source.email = { ...email, code: 'SALE10' }
    m.code.mockResolvedValue('expired')
    await expect(buildDeliveryPreflight(s.db, s.job, client)).rejects.toThrow(
      'offer'
    )
  })
  it('blocks a remote subject or preview edit', async () => {
    const s = fixture()
    m.remote.mockResolvedValue({
      status: 'draft',
      campaignId: 'C01',
      variations: [{ subject: 'Changed', preview: email.preheader }]
    })
    await expect(buildDeliveryPreflight(s.db, s.job, client)).rejects.toThrow(
      'changed in Klaviyo'
    )
    expect(m.window).not.toHaveBeenCalled()
  })
  it('blocks an unavailable template comparison', async () => {
    const s = fixture()
    m.edited.mockResolvedValue(null)
    await expect(buildDeliveryPreflight(s.db, s.job, client)).rejects.toThrow(
      'changed in Klaviyo'
    )
  })
  it('requires a complete passing saved provider check set', async () => {
    const s = fixture()
    s.job.snapshot_push.checks = []
    await expect(buildDeliveryPreflight(s.db, s.job, client)).rejects.toThrow(
      'passing delivery checks'
    )
  })
  it('does not ignore current recipient expansion or broken links', async () => {
    const s = fixture()
    m.audience.mockRejectedValue(new Error('Recipients changed'))
    await expect(buildDeliveryPreflight(s.db, s.job, client)).rejects.toThrow(
      'Recipients changed'
    )
    expect(m.window).not.toHaveBeenCalled()
  })
  it('rechecks every stored design against current content rules', async () => {
    const s = fixture()
    s.job.snapshot_email = { ...email, designA: '<p>Unsupported claim</p>' }
    Object.assign(s.source.email, { designA: '<p>Unsupported claim</p>' })
    m.hard.mockImplementation((html: string) =>
      html.includes('Unsupported') ? [{ problem: 'Unsupported claim' }] : []
    )
    await expect(buildDeliveryPreflight(s.db, s.job, client)).rejects.toThrow(
      'current brand and content checks'
    )
    expect(m.remote).not.toHaveBeenCalled()
  })
})
