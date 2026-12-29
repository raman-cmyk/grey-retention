import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/features/campaign-workspace/reference-layout', () => ({
  readReferenceOriginal: vi.fn()
}))
vi.mock('@/features/onboarding/store-source', () => ({
  ownStoreSource: vi.fn()
}))
const packs = vi.hoisted(() => ({
  chosen: vi.fn(async (): Promise<unknown> => ({
    pack: null,
    designs: null,
    failed: false
  })),
  read: vi.fn()
}))
vi.mock('@/features/journey/pack-store', () => ({ chosenPack: packs.chosen }))
vi.mock('@/features/design-packs/data', () => ({ designPack: packs.read }))
vi.mock('./campaign-context', () => ({ readCampaignContext: vi.fn() }))
vi.mock('./brand-kit', async (original) => ({
  ...(await original<typeof import('./brand-kit')>()),
  readDesignFacts: async () => [],
  readBrandSocials: async () => []
}))
vi.mock('./product-photos', async (original) => ({
  ...(await original<typeof import('./product-photos')>()),
  readClientProductPhotos: async (
    _db: unknown,
    _tenant: unknown,
    products: unknown[]
  ) => products.map(() => ({ photos: [], variants: [] })),
  productPhotoOptions: async () => []
}))
import { readReferenceOriginal } from '@/features/campaign-workspace/reference-layout'
import { ownStoreSource } from '@/features/onboarding/store-source'
import { sampleStoreSource } from '@/features/email-build/ports'
import { SupabaseOfferSource } from '@/features/offers/source'
import { clientDesignTools } from './engine'
import { readCampaignContext } from './campaign-context'
import type { ClientDesignDb, DesignJob } from './store'

const jobId = '4828aef0-7c08-41e1-a1f2-34f4aca2f659'
const lease = 'a8a49bd2-73a1-4767-9fae-0166f6b1f8c1'
const actor = { id: 'connection', actor_id: 'owner', tenant_id: 'tenant' }

function connector(row: object | null) {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: row, error: null })
  }
  const from = vi.fn().mockReturnValue(query)
  return {
    query,
    from,
    tools: clientDesignTools(
      { from } as unknown as ClientDesignDb,
      actor,
      'https://gros.example'
    )
  }
}

describe('campaign and photo MCP tools require a fresh tenant-scoped claim', () => {
  for (const tool of [
    'get_campaign_context',
    'list_brand_photos',
    'open_brand_photo'
  ] as const) {
    const args = {
      job_id: jobId,
      lease_token: lease,
      ...(tool === 'open_brand_photo' ? { photo_id: 'a'.repeat(64) } : {})
    }
    it(tool + ' cannot open another workspace’s job', async () => {
      const client = connector(null)
      await expect(client.tools[tool].call(args)).rejects.toThrow(
        'job is unavailable'
      )
      expect(client.query.eq.mock.calls).toEqual([
        ['tenant_id', actor.tenant_id],
        ['id', jobId]
      ])
      expect(client.from.mock.calls).toEqual([['client_design_jobs']])
    })
    it(
      tool +
        ' rejects a job leased to another user before reading any evidence',
      async () => {
        const client = connector({
          worker: 'other-owner',
          lease,
          status: 'claimed',
          lease_until: '2099-12-18T00:00:00Z'
        })
        await expect(client.tools[tool].call(args)).rejects.toThrow(
          'Claim this design job'
        )
        // The job alone: FLOW-115 asks first whether it is a text.
        expect(new Set(client.from.mock.calls.flat())).toEqual(
          new Set(['client_design_jobs'])
        )
      }
    )
  }
})

it('reads the store with the products the owner chose, so an add-on stays (ONB-202)', async () => {
  const tenant = 'bea58105-bfa1-43f1-ab2c-959d9d9ceed0'
  // The read itself is what is checked: a sample store then ends the call.
  const read = vi.fn(async () => sampleStoreSource.read('fixture'))
  vi.mocked(ownStoreSource).mockReturnValueOnce({ read })
  const rows: Record<string, object> = {
    client_design_jobs: {
      id: jobId,
      campaign_id: jobId,
      tenant_id: tenant,
      worker: actor.actor_id,
      lease,
      status: 'claimed',
      lease_until: '2099-12-18T00:00:00Z',
      playbook: null
    },
    reference_campaigns: {
      id: jobId,
      tenant_id: tenant,
      actor_id: tenant,
      reference_id: jobId,
      revision: 1,
      timezone: 'UTC',
      state: 'generating',
      progress: 'Queued',
      error: null,
      draft: null,
      edits: null,
      checkpoint: {
        setup: {
          id: jobId,
          title: 'Gifts',
          brief: 'Gifts for winter',
          goal: '',
          date: '2027-02-01',
          time: '10:00',
          products: [
            { id: 'throw', title: 'Linen throw' },
            { id: 'card', title: 'Gift Card' }
          ],
          offer: null,
          audience: { id: 'Engaged90', label: 'Engaged 90 days' }
        }
      },
      send_at: null,
      image_path: null,
      phone_path: null,
      source_path: null,
      lease_token: null,
      lease_until: null
    }
  }
  const from = (table: string) => {
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => ({ data: rows[table] ?? null, error: null })
    }
    return query
  }
  const tools = clientDesignTools(
    { from } as unknown as ClientDesignDb,
    { ...actor, tenant_id: tenant },
    'https://gros.example'
  )
  await expect(
    tools.get_campaign_context.call({ job_id: jobId, lease_token: lease })
  ).rejects.toThrow('live campaign or connected catalog')
  expect(read).toHaveBeenCalledWith(tenant, { keep: ['throw', 'card'] })
})

it('pins the GROS campaign direction on the MCP claim and returns the same offer on later evidence reads', async () => {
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
    checkpoint: {},
    send_at: null,
    image_path: null,
    phone_path: null,
    source_path: null,
    lease_token: null,
    lease_until: null
  }
  let job: Partial<DesignJob> = {
    id: jobId,
    campaign_id: campaignId,
    tenant_id: tenant,
    status: 'queued',
    playbook: null
  }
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
    await tools.claim_job.call({ job_id: jobId, claim_request: lease })
    const direction = job.playbook?.campaign_direction
    expect(direction).toMatchObject({
      objective: 'product_discovery',
      angle: expect.stringContaining('choose a gift'),
      offer: { kind: 'percent', code: 'OURS10', percent: 10 }
    })
    const handoff = await tools.get_campaign_context.call({
      job_id: jobId,
      lease_token: lease
    })
    expect(handoff).toMatchObject({ campaign_direction: direction })
    expect(vi.mocked(readCampaignContext).mock.lastCall?.[2]).toMatchObject({
      offer: brandOffer,
      eligibleOffers: [brandOffer]
    })
    await tools.claim_job.call({ job_id: jobId, claim_request: lease })
    expect(vi.mocked(readReferenceOriginal)).toHaveBeenCalledTimes(1)
    expect(job.playbook?.campaign_direction).toEqual(direction)

    offers.mockResolvedValue({ maxDiscountPercent: 10, codes: [] })
    const expired = await tools.get_campaign_context.call({
      job_id: jobId,
      lease_token: lease
    })
    expect(expired).toMatchObject({
      campaign_direction: { offer: { kind: 'needs_review' } }
    })
    expect(vi.mocked(readCampaignContext).mock.lastCall?.[2]).toMatchObject({
      offer: null,
      eligibleOffers: []
    })
  } finally {
    offers.mockRestore()
  }
})

it('gives an email of a flow its flow rules, one stand-in product and no offer (FLOW-102)', async () => {
  const tenant = 'bea58105-bfa1-43f1-ab2c-959d9d9ceed0'
  const owner = '49dd3d77-289d-4c46-a74a-be1fd8f1aa38'
  const campaignId = '3ed0768a-70cc-48bd-b076-1324cefebece'
  const referenceId = 'ca404d7f-7ab3-4f2e-9159-97ad07b98654'
  const sample = await sampleStoreSource.read('fixture')
  const store = {
    ...sample,
    sample: false,
    brand: { ...sample.brand, logo: undefined, logoOnDark: undefined }
  }
  vi.mocked(ownStoreSource).mockReturnValue({ read: async () => store })
  const offers = vi
    .spyOn(SupabaseOfferSource.prototype, 'offers')
    .mockResolvedValue({
      maxDiscountPercent: 10,
      codes: [{ code: 'OURS10', percent: 10, expiresAt: null }]
    })
  vi.mocked(readReferenceOriginal).mockResolvedValue({
    id: referenceId,
    subject: 'You left something behind',
    preview: null,
    angle: 'reminder',
    emailType: 'abandoned_cart',
    offerType: 'none',
    hasOriginal: true,
    captureId: 'fixture',
    html: '<h1>You left something behind</h1>'
  })
  vi.mocked(readCampaignContext).mockResolvedValue({
    offers: { history_status: 'unavailable', historical_evidence: [] },
    angles: { brand_book: [], measured_angles: [] },
    winning_products: []
  } as unknown as Awaited<ReturnType<typeof readCampaignContext>>)
  const step = {
    flow: '0d0b0f3e-58a2-4f0e-9a43-5d5a3f1a2b10',
    kind: 'cart',
    position: 2,
    of: 2,
    waitHours: 24
  }
  let changes: { data: unknown; error: unknown } = { data: [], error: null }
  const shown = {
    subject: 'Still thinking it over?',
    preview: 'Your cart is saved',
    html: '<h1>Your cart is saved</h1>',
    links: []
  }
  const campaign = {
    id: campaignId,
    tenant_id: tenant,
    actor_id: owner,
    reference_id: referenceId,
    revision: 1,
    timezone: 'UTC',
    state: 'generating',
    progress: 'Waiting for your Claude design task',
    error: null,
    draft: null as null | typeof shown,
    edits: null,
    checkpoint: {
      referenceEngine: 'client_claude',
      autopilotHold: true,
      journeyFlow: step
    },
    send_at: null,
    image_path: null,
    phone_path: null,
    source_path: null,
    lease_token: null,
    lease_until: null
  }
  let job: Partial<DesignJob> = {
    id: jobId,
    campaign_id: campaignId,
    tenant_id: tenant,
    type: 'sequence_step',
    status: 'queued',
    playbook: null
  }
  const from = (table: string) => {
    // A list read of the flow's rows: only this email, made or not.
    const listed = {
      data:
        table === 'reference_campaigns'
          ? [campaign]
          : table === 'client_design_jobs'
            ? [job]
            : [],
      error: null
    }
    const select = {
      then: (done: (value: typeof listed) => unknown) => done(listed),
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn(() =>
        table === 'client_design_submissions'
          ? select
          : Promise.resolve(
              table === 'journey_flow_changes'
                ? changes
                : { data: [], error: null }
            )
      ),
      maybeSingle: vi.fn(async () => ({
        data:
          table === 'client_design_jobs'
            ? job
            : table === 'reference_campaigns'
              ? campaign
              : table === 'competitor_emails'
                ? { subject: 'You left something behind' }
                : null,
        error: null
      }))
    }
    return select
  }
  // The saved phone capture of the reference, and its receipt.
  const capture = await sharp({
    create: { width: 375, height: 900, channels: 3, background: '#fff' }
  })
    .jpeg()
    .toBuffer()
  const storage = {
    from: () => ({
      download: async (path: string) => ({
        data: new Blob([
          path.endsWith('.json')
            ? JSON.stringify({
                sha256: createHash('sha256').update(capture).digest('hex'),
                leadArtwork: true
              })
            : new Uint8Array(capture)
        ]),
        error: null
      }),
      upload: async () => ({ data: {}, error: null }),
      createSignedUrl: async () => ({
        data: { signedUrl: 'https://gros.example/file' },
        error: null
      })
    })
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
      { from, rpc, storage } as unknown as ClientDesignDb,
      { id: 'connector', tenant_id: tenant, actor_id: owner },
      'https://gros.example'
    )
    await tools.claim_job.call({ job_id: jobId, claim_request: lease })
    const playbook = job.playbook!
    expect(playbook.flow_step).toBe(1)
    expect(playbook.version).toMatch(/^flow\./)
    // FLOW-DESIGN-001: its own playbook, without the clone skill.
    expect(playbook).toMatchObject({ flow_design: 1, flow_pack: null })
    expect(playbook).not.toHaveProperty('skill_pack')
    expect(playbook.text).toContain('WRITE THE WORDS')
    expect(playbook.text).toContain('data-gros-cart="image"')
    const direction = playbook.campaign_direction!
    expect(direction).toMatchObject({
      source: 'journey_flow',
      offer: { kind: 'none' }
    })
    expect(
      store.products.some(({ id }) => id === direction.lead_product_id)
    ).toBe(true)

    // Claude stopped and picks the task up again: the same stand-in, so a
    // half-made design and its registered pictures still fit.
    store.products = [...store.products].reverse()
    await tools.claim_job.call({ job_id: jobId, claim_request: lease })
    expect(job.playbook?.campaign_direction).toEqual(direction)

    // The owner chose a pack of real emails: nothing is made yet, so the
    // email is designed in it, starting from the pack's closest email.
    const inPack = (id: string, role: string) => ({
      id,
      title: `Email ${id.at(-1)}`,
      emailType: 'abandoned_cart',
      role,
      quality: 5
    })
    const near = '00000000-0000-4000-8000-0000000000b1'
    const other = '00000000-0000-4000-8000-0000000000b2'
    const pack = {
      id: '00000000-0000-4000-8000-0000000000c1',
      name: 'Warm letters',
      emails: [inPack(other, 'first_touch'), inPack(near, 'follow_up')]
    }
    packs.chosen.mockResolvedValue({ pack: null, designs: pack, failed: false })
    packs.read.mockResolvedValue(pack)
    job = { ...job, status: 'queued', lease: null }
    await tools.claim_job.call({ job_id: jobId, claim_request: lease })
    expect(job.playbook?.flow_pack).toEqual({ id: pack.id, email: near })
    expect(job.playbook?.campaign_direction?.lead_product_id).toBe(
      direction.lead_product_id
    )
    const packed = (await tools.get_job.call({
      job_id: jobId
    })) as unknown as { brief: Record<string, unknown> }
    expect(packed.brief).toMatchObject({
      required_skill: null,
      visual_review: { submit_with: 'flow_review' },
      flow_step: {
        design_pack: {
          kind: 'emails',
          name: 'Warm letters',
          closest_email_id: near
        },
        other_emails: []
      }
    })
    expect(vi.mocked(readReferenceOriginal).mock.lastCall?.[2]).toBe(near)
    const open = (email_id: string) =>
      tools.open_pack_email.call({
        job_id: jobId,
        lease_token: lease,
        email_id
      })
    expect(await open(other)).toMatchObject({ brief: { id: other } })
    expect(vi.mocked(readReferenceOriginal).mock.lastCall?.[2]).toBe(other)
    await expect(open(referenceId)).rejects.toThrow('not in the design pack')
    packs.chosen.mockResolvedValue({ pack: null, designs: null, failed: true })
    job = { ...job, status: 'queued', lease: null }
    await expect(
      tools.claim_job.call({ job_id: jobId, claim_request: lease })
    ).rejects.toThrow('design pack')
    packs.chosen.mockResolvedValue({
      pack: null,
      designs: null,
      failed: false
    })
    job = { ...job, status: 'claimed', lease }

    // FLOW-107: the owner's words reach Claude, with the email they look at.
    const said = (n: number, state: string) => ({
      id: `00000000-0000-4000-8000-00000000000${n}`,
      campaign_id: campaignId,
      words: `Change ${n}`,
      state,
      before_version: 1
    })
    changes = {
      data: [said(1, 'done'), said(2, 'undone'), said(3, 'open')],
      error: null
    }
    campaign.draft = shown
    const claim = { job_id: jobId, lease_token: lease }
    expect(JSON.stringify(await tools.get_job.call({ job_id: jobId }))).toMatch(
      /asked\W+Change 3\W+earlier\W+Change 1\W/
    )
    expect(JSON.stringify(await tools.get_saved_design.call(claim))).toContain(
      'owner_sees'
    )
    // Never a design that misses the request without a word.
    changes = { data: null, error: { code: 'x' } }
    await expect(tools.get_job.call({ job_id: jobId })).rejects.toThrow(
      'The changes the owner asked for could not be read.'
    )

    // FLOW-109: an email about the brand gets a few products, without
    // prices, and keeps the same ones when the bestsellers change.
    changes = { data: [], error: null }
    const given = async () => {
      const got = (await tools.get_job.call({ job_id: jobId })) as unknown as {
        brief: {
          omit_prices: boolean
          flow_step: { cart_block: unknown }
          products: { id: string; price?: string }[]
        }
      }
      return got.brief
    }
    expect((await given()).products).toHaveLength(1)
    campaign.checkpoint.journeyFlow = {
      ...step,
      kind: 'welcome',
      position: 3,
      of: 3,
      waitHours: 96
    }
    const again = (id: string) => ({
      ...store.products[0]!,
      id,
      title: `Product ${id.at(-1)}`
    })
    store.products = [
      ...store.products,
      again('00000000-0000-4000-8000-0000000000a1'),
      again('00000000-0000-4000-8000-0000000000a2'),
      again('00000000-0000-4000-8000-0000000000a3')
    ]
    job = { ...job, status: 'queued', playbook: null, lease: null }
    await tools.claim_job.call({ job_id: jobId, claim_request: lease })
    const welcome = await given()
    expect(welcome.omit_prices).toBe(true)
    expect(welcome.flow_step.cart_block).toBeNull()
    expect(welcome.products).toHaveLength(3)
    expect(welcome.products.every((p) => !('price' in p))).toBe(true)
    const ids = welcome.products.map((p) => p.id)
    store.products = [...store.products].reverse()
    job = { ...job, status: 'queued', lease: null }
    await tools.claim_job.call({ job_id: jobId, claim_request: lease })
    expect((await given()).products.map((p) => p.id)).toEqual(ids)
  } finally {
    offers.mockRestore()
  }
})
