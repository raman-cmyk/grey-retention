import { expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/features/campaign-workspace/reference-layout', () => ({
  readReferenceOriginal: vi.fn()
}))
vi.mock('@/features/onboarding/store-source', () => ({
  ownStoreSource: vi.fn()
}))
vi.mock('@/features/angles/use', () => ({ angleForEmail: vi.fn() }))
vi.mock('./campaign-context', () => ({ readCampaignContext: vi.fn() }))
vi.mock('./brand-kit', async (original) => ({
  ...(await original<typeof import('./brand-kit')>()),
  readDesignFacts: async () => [],
  readBrandSocials: async () => []
}))
vi.mock('./product-photos', async (original) => ({
  ...(await original<typeof import('./product-photos')>()),
  readClientProductPhotos: async () => []
}))
import { readReferenceOriginal } from '@/features/campaign-workspace/reference-layout'
import { ownStoreSource } from '@/features/onboarding/store-source'
import { sampleStoreSource } from '@/features/email-build/ports'
import { SupabaseOfferSource } from '@/features/offers/source'
import { angleForEmail } from '@/features/angles/use'
import { clientDesignTools } from './engine'
import { readCampaignContext } from './campaign-context'
import type { ClientDesignDb, DesignJob } from './store'
import { setupFixture } from '@/tests/fixtures/campaign-setup'
import type { SetupInput } from '@/features/campaign-workspace/setup-contract'

const jobId = '4828aef0-7c08-41e1-a1f2-34f4aca2f659'
const lease = 'a8a49bd2-73a1-4767-9fae-0166f6b1f8c1'
const approved = {
  id: '00000000-0000-4000-8000-000000000001',
  words: 'One jar replaces five creams',
  kind: 'replaces' as const,
  role: 'main' as const,
  only_for: null,
  proof: '12 ads · $1,000 spent · 40 purchases · 3.0 ROAS',
  layout: 'comparison',
  how_to_show_it: 'Compare them.'
}

it('hands Claude the approved angle and its proof with the claimed job', async () => {
  const tenant = 'bea58105-bfa1-43f1-ab2c-959d9d9ceed0'
  const owner = '49dd3d77-289d-4c46-a74a-be1fd8f1aa38'
  const campaignId = '3ed0768a-70cc-48bd-b076-1324cefebece'
  const referenceId = 'ca404d7f-7ab3-4f2e-9159-97ad07b98654'
  const brandOffer = { code: 'OURS10', percent: 10, expiresAt: null }
  const store = { ...(await sampleStoreSource.read('fixture')), sample: false }
  vi.mocked(ownStoreSource).mockReturnValue({ read: async () => store })
  const offers = vi
    .spyOn(SupabaseOfferSource.prototype, 'offers')
    .mockResolvedValue({ maxDiscountPercent: 10, codes: [brandOffer] })
  vi.mocked(readReferenceOriginal).mockResolvedValue({
    id: referenceId,
    subject: '20% off gifts for winter',
    preview: null,
    angle: 'gifting',
    emailType: 'gift_guide',
    offerType: 'percent_off',
    hasOriginal: true,
    captureId: 'fixture',
    html: '<h1>20% off gifts for winter</h1>'
  })
  vi.mocked(readCampaignContext).mockResolvedValue({
    offers: { history_status: 'unavailable', historical_evidence: [] },
    angles: { brand_book: [], measured_angles: [] },
    winning_products: []
  } as unknown as Awaited<ReturnType<typeof readCampaignContext>>)
  const campaign = {
    id: campaignId,
    tenant_id: tenant,
    actor_id: owner,
    reference_id: referenceId,
    revision: 1,
    timezone: 'UTC',
    state: 'generating',
    progress: 'Queued',
    error: null,
    draft: null,
    edits: null,
    checkpoint: {} as Record<string, unknown>,
    send_at: null,
    image_path: null,
    phone_path: null,
    source_path: null,
    lease_token: null,
    lease_until: null
  }
  const queued: Partial<DesignJob> = {
    id: jobId,
    campaign_id: campaignId,
    tenant_id: tenant,
    status: 'queued',
    playbook: null
  }
  let job = queued
  let setup: SetupInput | null = null
  const from = (table: string) => {
    const select = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [], error: null }),
      maybeSingle: vi.fn(async () => ({
        data:
          table === 'client_design_jobs'
            ? job
            : table === 'reference_campaigns'
              ? campaign
              : table === 'competitor_emails'
                ? { subject: '20% off gifts for winter' }
                : table === 'campaign_setups' && setup
                  ? { input: setup }
                  : null,
        error: null
      }))
    }
    return select
  }
  const rpc = vi.fn(
    async (_name: string, args: { p_playbook: DesignJob['playbook'] }) => {
      job = {
        ...job,
        status: 'claimed',
        worker: owner,
        lease,
        lease_until: '2099-12-18T00:00:00.000Z',
        playbook: args.p_playbook
      }
      return { data: job, error: null }
    }
  )
  try {
    const tools = clientDesignTools(
      { from, rpc } as unknown as ClientDesignDb,
      { id: 'connector', tenant_id: tenant, actor_id: owner },
      'https://gros.example'
    )
    vi.mocked(angleForEmail).mockResolvedValue({
      approved,
      words: approved.words
    })
    const args = { job_id: jobId, lease_token: lease }
    await tools.claim_job.call({ job_id: jobId, claim_request: lease })
    expect(vi.mocked(angleForEmail).mock.lastCall?.[1]).toMatchObject({
      tenantId: tenant,
      key: `design:${jobId}`,
      product: expect.any(String),
      catalog: store.products.map((p) => p.title),
      ownerWords: null
    })
    const wanted = {
      campaign_direction: { angle: approved.words, approved_angle: approved }
    }
    // get_job reads the same saved direction.
    expect(job.playbook).toMatchObject(wanted)
    expect(await tools.get_campaign_context.call(args)).toMatchObject(wanted)
    // Claimed again: the saved choice stays, nothing is picked twice.
    await tools.claim_job.call({ job_id: jobId, claim_request: lease })
    expect(vi.mocked(angleForEmail)).toHaveBeenCalledTimes(1)

    // A design used again: the old subject GROS filled in is not his idea.
    const ownerWords = async (brief: string) => {
      setup = { ...setupFixture, brief, prefill: 'Your old subject' }
      campaign.checkpoint = {
        setup: {
          id: referenceId,
          title: setup.title,
          brief,
          goal: brief,
          date: setup.date,
          time: setup.time,
          products: store.products
            .slice(0, 1)
            .map(({ id, title }) => ({ id, title })),
          offer: null,
          audience: { id: 'Engaged90', label: 'Engaged 90 days' }
        }
      }
      job = queued
      await tools.claim_job.call({ job_id: jobId, claim_request: lease })
      return vi.mocked(angleForEmail).mock.lastCall?.[1]
    }
    expect(await ownerWords('Your old subject')).toMatchObject({
      ownerWords: null,
      audience: 'Engaged 90 days'
    })
    expect(await ownerWords('Tell our founder story')).toMatchObject({
      ownerWords: 'Tell our founder story'
    })
    // GROS-ASK-005: no product chosen, so no reason to buy one either.
    vi.mocked(angleForEmail).mockClear()
    const said = 'We open our studio for visitors on January 16.'
    setup = { ...setupFixture, mode: 'single', brief: said, productIds: [] }
    const saved = campaign.checkpoint.setup as object
    campaign.checkpoint = {
      setup: { ...saved, brief: said, goal: said, products: [] }
    }
    const listed = store.products.map((p, i) => ({
      ...p,
      id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`
    }))
    vi.mocked(ownStoreSource).mockReturnValue({
      read: async () => ({ ...store, products: listed })
    })
    job = queued
    await tools.claim_job.call({ job_id: jobId, claim_request: lease })
    expect(vi.mocked(angleForEmail)).not.toHaveBeenCalled()
    expect(job.playbook).toMatchObject({
      campaign_direction: { no_product: true, goal: said }
    })
    // The bestsellers change and no product has a photo: the job goes on.
    vi.mocked(ownStoreSource).mockReturnValue({
      read: async () => ({
        ...store,
        products: listed.toReversed().map((p) => ({ ...p, image: '' }))
      })
    })
    const review = (await tools.review_copy.call({
      ...args,
      copy: {
        lead_product_id: job.playbook!.campaign_direction!.lead_product_id,
        angle: said,
        subject: 'Come and see where we work',
        preview_text: 'Our studio is open on January 16.',
        blocks: [
          { id: 'hero', text: 'We open our doors' },
          { id: 'primary_cta', text: 'Plan your visit' }
        ]
      }
    })) as unknown as { issues: { message: string }[] }
    expect(review.issues.map(({ message }) => message)).toEqual([
      expect.stringContaining('editorial_plan')
    ])
  } finally {
    offers.mockRestore()
  }
})
