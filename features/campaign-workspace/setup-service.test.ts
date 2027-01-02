// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  own: vi.fn(),
  audience: vi.fn(),
  mode: vi.fn(),
  letter: vi.fn(),
  rpc: vi.fn(),
  prepare: vi.fn(),
  options: vi.fn(),
  reference: vi.fn(),
  hasAngle: vi.fn(),
  angles: vi.fn(),
  peek: vi.fn(),
  catalog: vi.fn()
}))
vi.mock('@/features/angles/use', () => ({
  hasApprovedAngle: m.hasAngle,
  anglesForEmails: m.angles,
  peekAngles: m.peek
}))
vi.mock('@/features/onboarding/catalog/read', () => ({
  listCatalog: m.catalog
}))
vi.mock('@/features/segments/service', () => ({
  prepareCampaignAudience: m.audience
}))
vi.mock('./delivery-store', () => ({ campaignMode: m.mode }))
vi.mock('./letter-preview', () => ({ previewLetter: m.letter }))
vi.mock('./setup-store', () => ({ ownSetup: m.own, setupRpc: () => m.rpc }))
vi.mock('./reference-layout', () => ({
  campaignOpeningReference: m.reference
}))
vi.mock('./setup-prepare', () => ({
  prepareSetup: m.prepare,
  setupOptions: m.options
}))
import { campaignSetupRequest } from './setup-service'
import { setupPlan } from './setup-plan'
import { setupMessages, SetupNeed, type SetupPreview } from './setup-contract'
import { playbooks } from './playbooks'
import { setupFixture as input } from '@/tests/fixtures/campaign-setup'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import type { SetupDb } from './setup-store'
import type { EmailUse } from '@/features/angles/use'
const id = '00000000-0000-4000-8000-000000000001',
  foreign = '00000000-0000-4000-8000-000000000002'
const ctx: ClientRequestContext = {
  kind: 'client',
  tenantId: id,
  userId: foreign,
  tenantRole: 'owner',
  timezone: 'UTC',
  tenantName: 'Example',
  tenantSlug: 'example'
}
const db = {} as SetupDb
const row = {
  id,
  revision: 2,
  state: 'draft',
  timezone: 'UTC',
  input,
  result: null
}
const result = { jobs: [{ index: 0, kind: 'email', id }], plannedSms: 0 }
const preview: SetupPreview = {
  timezone: 'UTC',
  messages: setupMessages(input, 'UTC', Date.parse('2026-12-15')),
  products: [{ id: 'one', title: 'Our product' }],
  audience: { id: 'Engaged90', label: 'Engaged 90 days' },
  offer: null,
  warnings: []
}
const deps = {
  service: vi.fn<() => SetupDb | null>(),
  kick: vi.fn<
    (jobs: { index: number; kind: 'email' | 'reference'; id: string }[]) => void
  >()
}
beforeEach(() => {
  vi.clearAllMocks()
  m.own.mockResolvedValue(row)
  m.rpc.mockResolvedValue({ data: result, error: null })
  m.prepare.mockResolvedValue(preview)
  m.hasAngle.mockResolvedValue(false)
  deps.service.mockReturnValue(db)
  m.mode.mockResolvedValue({ mode: 'manual' })
  m.audience.mockResolvedValue({
    id: 'ProductBuyers',
    label: 'Customers',
    excluded: ['RecentOrders']
  })
})
describe('durable campaign setup service', () => {
  it('passes worker access for audience recovery only after resolving the owner tenant', async () => {
    m.options.mockResolvedValue({ audiences: [] })
    await campaignSetupRequest({ op: 'options' }, ctx, db, deps)
    expect(m.options).toHaveBeenCalledWith(db, ctx.tenantId, deps.service)
    m.options.mockClear()
    await expect(
      campaignSetupRequest(
        { op: 'options' },
        { ...ctx, tenantRole: 'staff' },
        db,
        deps
      )
    ).rejects.toMatchObject({ status: 403 })
    expect(m.options).not.toHaveBeenCalled()
    expect(deps.service).not.toHaveBeenCalled()
  })
  it('denies staff before reading data or invoking the privileged client', async () => {
    await expect(
      campaignSetupRequest(
        { op: 'build', id, revision: 2, confirmed: true },
        { ...ctx, tenantRole: 'staff' },
        db,
        deps
      )
    ).rejects.toMatchObject({ status: 403 })
    expect(m.own).not.toHaveBeenCalled()
    expect(deps.service).not.toHaveBeenCalled()
  })
  it('does not accept forged tenant, plan, actor or unconfirmed builds', async () => {
    for (const raw of [
      { op: 'build', id, revision: 2 },
      { op: 'build', id, revision: 2, confirmed: true, tenant: foreign },
      { op: 'save', input, prepared: preview }
    ])
      await expect(campaignSetupRequest(raw, ctx, db, deps)).rejects.toThrow()
    expect(m.rpc).not.toHaveBeenCalled()
  })
  it('binds reads to session tenant and actor and refuses stale revisions', async () => {
    await expect(
      campaignSetupRequest({ op: 'preview', id, revision: 1 }, ctx, db, deps)
    ).rejects.toMatchObject({ status: 409 })
    expect(m.own).toHaveBeenCalledWith(db, ctx.tenantId, ctx.userId, id)
    expect(m.prepare).not.toHaveBeenCalled()
  })
  it('opens the exact reference saved on an owned draft without starting a job', async () => {
    const draft = { ...row, input: { ...input, reference: foreign } }
    const reference = {
      id: foreign,
      subject: 'Saved competitor email',
      html: '<p>Saved competitor layout</p>'
    }
    m.own.mockResolvedValue(draft)
    m.reference.mockResolvedValue(reference)
    expect(
      await campaignSetupRequest({ op: 'read', id }, ctx, db, deps)
    ).toEqual({ setup: draft, reference })
    expect(m.own).toHaveBeenCalledWith(db, ctx.tenantId, ctx.userId, id)
    expect(m.reference).toHaveBeenCalledWith(ctx.tenantId, foreign, db)
    expect(deps.kick).not.toHaveBeenCalled()
  })
  it('writes a text email for the owner only, saving and building nothing (GROS-ASK-003)', async () => {
    const text = { ...input, channel: 'email_text', reference: null }
    const ask = (x: object, who = ctx) =>
      campaignSetupRequest(
        { op: 'letter', request: id, input: text, ...x },
        who,
        db,
        deps
      )
    const letter = {
      subject: 'Sorry',
      preheader: '',
      body: ['We are sorry.'],
      signoff: 'Warmly,',
      signature: 'Us',
      links: []
    }
    m.letter.mockResolvedValue(letter)
    const change = { ask: 'Shorter', previous: letter }
    expect(await ask({ change })).toEqual({ letter })
    expect(m.letter).toHaveBeenCalledWith(
      db,
      ctx.tenantId,
      expect.objectContaining({ request: id, preview, change })
    )
    m.letter.mockClear()
    await expect(
      ask({}, { ...ctx, tenantRole: 'staff' } as typeof ctx)
    ).rejects.toMatchObject({ status: 403 })
    await expect(
      ask({ input: { ...text, channel: 'email_design' } })
    ).rejects.toMatchObject({ status: 400 })
    m.prepare.mockRejectedValueOnce(new Error('Pick another code.'))
    await expect(ask({})).rejects.toThrow('Pick another code.')
    expect(m.letter).not.toHaveBeenCalled()
    for (const none of [
      () => m.letter.mockResolvedValueOnce(null),
      () => m.letter.mockRejectedValueOnce(new Error('down'))
    ]) {
      none()
      await expect(ask({})).rejects.toMatchObject({ status: 503 })
    }
    expect(m.rpc).not.toHaveBeenCalled()
    expect(deps.kick).not.toHaveBeenCalled()
  })
  it('previews without enqueuing or creating the privileged client', async () => {
    expect(
      await campaignSetupRequest(
        { op: 'preview', id, revision: 2 },
        ctx,
        db,
        deps
      )
    ).toEqual({ preview })
    expect(m.rpc).not.toHaveBeenCalled()
    expect(deps.service).not.toHaveBeenCalled()
  })
  it('rechecks sources before one atomic submission and dispatches its returned jobs only', async () => {
    await campaignSetupRequest(
      { op: 'build', id, revision: 2, confirmed: true },
      ctx,
      db,
      deps
    )
    expect(m.prepare).toHaveBeenCalledWith(
      db,
      ctx.tenantId,
      'UTC',
      input,
      expect.any(Number),
      deps.service
    )
    expect(m.rpc).toHaveBeenCalledOnce()
    expect(m.rpc.mock.calls[0]![1].prepared.plan.batches[0].plan).toMatchObject(
      { own: true, sample: false }
    )
    expect(m.rpc).toHaveBeenCalledWith(
      'submit_client_design_setup',
      expect.objectContaining({
        t: ctx.tenantId,
        actor: ctx.userId,
        target: id,
        expected: 2
      })
    )
    expect(deps.kick).toHaveBeenCalledWith(result.jobs)
  })
  it('gives each email of a sequence its approved angle in date order, and none without one (ANGLE-002)', async () => {
    const sequence = {
      ...input,
      mode: 'sequence' as const,
      playbook: playbooks[0]!.id,
      intensity: 'aggressive' as const,
      brief: 'Product: Our product'
    }
    const messages = setupMessages(sequence, 'UTC', Date.parse('2026-12-15'))
    m.own.mockResolvedValue({ ...row, input: sequence })
    m.prepare.mockResolvedValue({ ...preview, messages })
    const build = () =>
      campaignSetupRequest(
        { op: 'build', id, revision: 2, confirmed: true },
        ctx,
        db,
        deps
      )
    const slots = () =>
      (
        m.rpc.mock.lastCall![1].prepared.plan as ReturnType<typeof setupPlan>
      ).batches.flatMap((b) => b.plan.slots)
    await build()
    expect(m.angles).not.toHaveBeenCalled()
    const plain = slots()
    expect(plain.some((s) => s.angle.includes('Reason to buy'))).toBe(false)
    // CAMP-NAME-001: the calendar shows this name, never the whole brief.
    const names = messages.map((x) => x.title)
    expect(plain.every((s) => names.includes(s.title!))).toBe(true)

    m.hasAngle.mockResolvedValue(true)
    // The whole store, not only what this campaign is about.
    m.catalog.mockResolvedValue([
      { title: 'Our product' },
      { title: 'Another product' }
    ])
    m.angles.mockImplementation(async (_db, uses: { key: string }[]) =>
      uses.map((use, i) =>
        i
          ? null
          : {
              words: `Reason for ${use.key}`,
              approved: {
                id: foreign,
                words: `Reason for ${use.key}`,
                kind: 'other',
                role: 'main',
                only_for: null,
                proof: 'Used in 3 emails',
                layout: null,
                how_to_show_it: null
              }
            }
      )
    )
    await build()
    expect(m.angles).toHaveBeenCalledTimes(1)
    const uses = m.angles.mock.lastCall![1] as EmailUse[]
    expect(uses[0]!.catalog).toEqual(['Our product', 'Another product'])
    expect(uses).toHaveLength(plain.length)
    expect(uses.map((u) => u.sendAt)).toEqual(uses.map((u) => u.sendAt).sort())
    // "Product: …" is what GROS put there, not the owner's own idea.
    expect(uses.every((u) => u.ownerWords === null)).toBe(true)
    expect(slots()[0]).toMatchObject({
      angle: `${plain[0]!.angle}. Reason to buy: Reason for ${uses[0]!.key}`,
      approvedAngle: { id: foreign }
    })
    expect(slots().slice(1)).toEqual(plain.slice(1))

    m.own.mockResolvedValue({
      ...row,
      input: { ...sequence, brief: 'Product: Our product\nTell our story' }
    })
    await build()
    expect(m.angles.mock.lastCall![1][0].ownerWords).toBe('Tell our story')

    // A store that cannot be read never holds the setup.
    m.catalog.mockRejectedValue(new Error('offline'))
    await build()
    expect(slots().some((s) => s.angle.includes('Reason to buy'))).toBe(false)
  })
  it('returns an accepted batch on a lost-response retry, even after its dates passed', async () => {
    m.own.mockResolvedValue({ ...row, state: 'submitted', result })
    expect(
      await campaignSetupRequest(
        { op: 'build', id, revision: 2, confirmed: true },
        ctx,
        db,
        deps
      )
    ).toMatchObject({ result })
    expect(m.prepare).not.toHaveBeenCalled()
    expect(m.rpc).not.toHaveBeenCalled()
    expect(deps.kick).not.toHaveBeenCalled()
  })
  it('keeps a saved draft if the worker or preparation is unavailable', async () => {
    deps.service.mockReturnValue(null)
    await expect(
      campaignSetupRequest(
        { op: 'build', id, revision: 2, confirmed: true },
        ctx,
        db,
        deps
      )
    ).rejects.toMatchObject({ status: 503 })
    expect(m.rpc).not.toHaveBeenCalled()
    m.prepare.mockRejectedValue(new Error('The offer expired.'))
    await expect(
      campaignSetupRequest({ op: 'preview', id, revision: 2 }, ctx, db, deps)
    ).rejects.toThrow('offer expired')
  })
  it('passes on what is missing, for the options and for a refused review', async () => {
    m.options.mockRejectedValue(new SetupNeed('Not connected', 'klaviyo'))
    await expect(
      campaignSetupRequest({ op: 'options' }, ctx, db, deps)
    ).rejects.toMatchObject({ need: 'klaviyo', message: 'Not connected' })
    m.prepare.mockRejectedValue(new SetupNeed('Gone', 'product'))
    await expect(
      campaignSetupRequest({ op: 'preview', id, revision: 2 }, ctx, db, deps)
    ).rejects.toMatchObject({ need: 'product', status: 400 })
  })
  it('never dispatches a rejected or stale database transaction', async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: 'PT409' } })
    await expect(
      campaignSetupRequest(
        { op: 'build', id, revision: 2, confirmed: true },
        ctx,
        db,
        deps
      )
    ).rejects.toMatchObject({ status: 409 })
    expect(deps.kick).not.toHaveBeenCalled()
  })
  it.each(playbooks.map((p) => [p.id] as const))(
    'batches the selected emails of %s and excludes provider follow-ups',
    (playbook) => {
      const messages = setupMessages(
        { ...input, mode: 'sequence', playbook, intensity: 'aggressive' },
        'UTC',
        Date.parse('2026-12-15')
      )
      const plan = setupPlan({ ...preview, messages }, input.brief)
      const indexes = plan.batches.flatMap((b) => b.indexes)
      expect(indexes.length).toBe(
        messages.filter((m) => m.channel !== 'sms' && !m.skipped).length
      )
      expect(indexes.every((index) => !messages[index]?.skipped)).toBe(true)
      expect(new Set(indexes).size).toBe(indexes.length)
      for (const b of plan.batches) {
        expect(b.plan.slots.length).toBeLessThanOrEqual(10)
        expect(
          Date.parse(b.plan.end) - Date.parse(b.plan.start)
        ).toBeLessThanOrEqual(14 * 86400000)
      }
    }
  )
})

it('keeps audience rules internal through save and preview, materializing only a confirmed build', async () => {
  const proposal = {
    words: 'mask buyers without recent orders',
    segment: {
      name: 'Mask buyers',
      include: [
        { kind: 'bought_product', products: ['Clay Mask'], withinDays: null }
      ],
      exclude: [{ kind: 'purchased', atLeast: 1, withinDays: 7 }]
    }
  }
  m.own.mockResolvedValue({
    ...row,
    input: {
      ...input,
      audience: 'gros:proposed-audience',
      audienceProposal: proposal
    }
  })
  m.rpc.mockResolvedValueOnce({ data: id, error: null })
  await campaignSetupRequest(
    {
      op: 'save',
      request: foreign,
      id: null,
      revision: 0,
      input: {
        ...input,
        audience: 'gros:proposed-audience',
        audienceProposal: proposal
      }
    },
    ctx,
    db,
    deps
  )
  expect(m.audience).not.toHaveBeenCalled()
  await campaignSetupRequest({ op: 'preview', id, revision: 2 }, ctx, db, deps)
  expect(m.audience).not.toHaveBeenCalled()
  for (const raw of [
    { op: 'build', id, revision: 2 },
    { op: 'build', id, revision: 1, confirmed: true }
  ])
    await expect(campaignSetupRequest(raw, ctx, db, deps)).rejects.toThrow()
  expect(m.audience).not.toHaveBeenCalled()
  await campaignSetupRequest(
    { op: 'build', id, revision: 2, confirmed: true },
    ctx,
    db,
    deps
  )
  expect(m.audience).toHaveBeenCalledWith(ctx, db, proposal)
  expect(m.rpc.mock.lastCall![1].prepared.preview.audience).toEqual({
    id: 'ProductBuyers',
    label: 'Customers',
    excluded: ['RecentOrders']
  })
  expect(
    m.rpc.mock.lastCall![1].prepared.plan.batches[0].plan.slots[0].audience
      .excluded
  ).toEqual(['RecentOrders'])
})

it('does not materialize an audience when campaign preparation is paused', async () => {
  m.own.mockResolvedValue({
    ...row,
    input: {
      ...input,
      audienceProposal: {
        words: 'repeat customers',
        segment: {
          name: 'Repeat',
          include: [{ kind: 'purchased', atLeast: 2, withinDays: null }],
          exclude: []
        }
      }
    }
  })
  m.mode.mockResolvedValue({ mode: 'paused' })
  await expect(
    campaignSetupRequest(
      { op: 'build', id, revision: 2, confirmed: true },
      ctx,
      db,
      deps
    )
  ).rejects.toThrow('paused')
  expect(m.audience).not.toHaveBeenCalled()
  expect(m.rpc).not.toHaveBeenCalled()
})
