// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  agent: vi.fn(),
  store: vi.fn(),
  issues: vi.fn(),
  photos: vi.fn()
}))
vi.mock('@/features/agents/runtime', () => ({ runAgent: m.agent }))
vi.mock('@/features/brand/onboarding/store-source', () => ({
  ownStoreSource: () => ({ read: m.store })
}))
vi.mock('../compile', async (original) => {
  const actual = await original<typeof import('../compile')>()
  return { ...actual, replicaIssues: m.issues }
})
vi.mock('../section-fidelity', async (original) => {
  const actual = await original<typeof import('../section-fidelity')>()
  return { ...actual, sectionFidelityIssues: () => [] }
})
vi.mock('../photo-assets', () => ({ brandPhotoAssets: m.photos }))
import { sampleStoreSource } from '@/features/email/build/ports'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { AiCall, RunLog } from '@/features/agents/runtime'
import type { MemoryStore } from '@/features/agents/memory'
import { replicaCheckpointSchema } from '../contracts'
import type { ReplicaSource } from '../source'
import {
  designerApplies,
  fitPlan,
  runDesignerStep,
  sectionHtml,
  type DesignerStep
} from './run'
import type { DesignPlan } from './plan-schema'
import { designPlanAgent, sectionBuilderAgent } from './agents'

const id = '00000000-0000-4000-8000-000000000001'
const reference: ReplicaSource = {
  html: '<p>a</p><p>b</p>',
  sections: [
    { ordinal: 1, html: '<p>Hero</p>' },
    { ordinal: 2, html: '<p>Button</p>' }
  ],
  layout: {
    width: 600,
    height: 800,
    sections: [
      { ordinal: 1, x: 0, y: 0, width: 600, height: 500 },
      { ordinal: 2, x: 0, y: 500, width: 600, height: 300 }
    ] as never
  },
  images: [{ mediaType: 'image/jpeg', base64: 'AAAA' }],
  visualMap: ['Visual 1: complete reference.'],
  names: [],
  subject: 'Reference',
  digest: 'current'
}
const progress = replicaCheckpointSchema.parse({
  request: {
    source: 'library',
    id,
    title: 'Your campaign',
    brief: 'Rebuild it',
    plannedDate: null
  }
})
const db = {
  from: () => {
    throw new Error('No offers configured')
  }
} as unknown as SupabaseClient<Database>
const shots = {
  sheet: vi.fn(async () => new Uint8Array([1, 2, 3])),
  crops: vi.fn(
    async (_: Uint8Array, __: number, boxes: unknown[]) =>
      boxes.map(() => new Uint8Array([9])) as Uint8Array[]
  )
}
const ctx = {
  ai: vi.fn() as AiCall,
  memory: {} as MemoryStore,
  log: {} as RunLog,
  shots
}
let store: Awaited<ReturnType<typeof sampleStoreSource.read>>
const photo = (n: number, url: string) => ({
  id: `P${n}`,
  url,
  kind: 'lifestyle' as const,
  text: 'none' as const,
  people: true,
  background: 'busy' as const,
  crop: 'any' as const,
  aspect: 1,
  product: null,
  about: null
})

const plan = (): DesignPlan => ({
  subject: 'New in',
  preview: 'Made for slow mornings',
  look: {
    headingPx: 32,
    bodyPx: 16,
    button: 'solid',
    corners: 8,
    notes: 'Airy'
  },
  sections: [
    {
      ordinal: 1,
      purpose: 'Hero',
      build: 'custom',
      block: null,
      content: 'Lead with the bestseller',
      swap: '',
      photos: ['P1', 'P99'],
      products: [store.products[0]!.id, 'nope'],
      background: '#fbf8f3'
    },
    {
      ordinal: 2,
      purpose: 'Button',
      build: 'block',
      block: 'cta',
      content: 'Shop now',
      swap: '',
      photos: [],
      products: [],
      background: null
    }
  ],
  limitations: []
})

const ok = <T>(output: T) => ({
  ok: true as const,
  output,
  runId: 'r',
  rules: [],
  provider: 'gemini' as const
})

const input = (p = progress) => ({
  tenant: id,
  chat: id,
  turn: `${id}:1`,
  progress: p,
  reference
})

async function planned() {
  m.agent.mockResolvedValueOnce(ok(plan()))
  const step = await runDesignerStep(db, input(), ctx)
  if (step.kind !== 'continue') throw new Error(`Expected a plan: ${step.kind}`)
  return step
}

beforeEach(async () => {
  vi.clearAllMocks()
  store = await sampleStoreSource.read(id)
  m.store.mockResolvedValue({ ...store, sample: false })
  m.issues.mockReturnValue([])
  m.photos.mockResolvedValue({
    photos: [photo(1, 'https://img.example/one.jpg')],
    cutoutLinks: {},
    cutoutPaths: new Set()
  })
})

describe('Designer v2 (DES-V2-001)', () => {
  it('applies only to a first build of a measured reference, unless switched off', () => {
    expect(designerApplies(progress, reference, {})).toBe(true)
    expect(
      designerApplies(progress, reference, { REFERENCE_DESIGNER: 'v1' })
    ).toBe(false)
    expect(
      designerApplies(progress, { ...reference, layout: undefined }, {})
    ).toBe(false)
    expect(
      designerApplies(
        { ...progress, candidate: { sections: [] } as never },
        reference,
        {}
      )
    ).toBe(false)
  })

  it('plans first, looking at the reference and a contact sheet of the brand photos', async () => {
    const step = await planned()
    expect(m.agent).toHaveBeenCalledTimes(1)
    expect(m.agent.mock.calls[0]![0]).toBe(designPlanAgent)
    const planInput = m.agent.mock.calls[0]![1]
    expect(planInput.images).toHaveLength(2)
    expect(planInput.visualMap[1]).toContain('P1')
    expect(planInput.blocks.map((b: { type: string }) => b.type)).not.toContain(
      'footer'
    )
    expect(m.agent.mock.calls[0]![2].callerKey).toBe(`designer:${id}:1:plan`)
    expect(shots.sheet).toHaveBeenCalledTimes(1)
    const d = step.progress.designer!
    // Unknown photos and products are dropped; the colour is mapped.
    expect(d.plan.sections[0]!.photos).toEqual(['P1'])
    expect(d.plan.sections[0]!.products).toEqual([store.products[0]!.id])
    expect(d.plan.sections[0]!.background).toBe('#fbf8f2')
    expect(d.photos).toEqual([{ id: 'P1', url: 'https://img.example/one.jpg' }])
    expect(step.progress.inFlight).toBe(false)
    expect(replicaCheckpointSchema.safeParse(step.progress).success).toBe(true)
  })

  it('still plans when the contact sheet cannot be drawn', async () => {
    shots.sheet.mockRejectedValueOnce(new Error('no browser'))
    await planned()
    expect(m.agent.mock.calls[0]![1].images).toHaveLength(1)
    expect(m.agent.mock.calls[0]![1].visualMap[1]).toContain('No contact sheet')
  })

  it('builds the sections side by side, reusing a tested block, then checks the whole email', async () => {
    const first = await planned()
    m.agent.mockImplementation(async (_def, sectionInput) =>
      sectionInput.section.ordinal === 1
        ? ok({
            ordinal: 1,
            purpose: 'Hero',
            mode: 'custom',
            blockJson: '',
            html: '<h1>Slow mornings</h1>',
            note: ''
          })
        : ok({
            ordinal: 2,
            purpose: 'Button',
            mode: 'block',
            blockJson: JSON.stringify({
              label: 'Shop the throw',
              url: store.brand.site
            }),
            html: '',
            note: 'No gift offered; showing the bestseller.'
          })
    )
    const step = await runDesignerStep(db, input(first.progress), ctx)
    expect(step.kind).toBe('ready')
    const calls = m.agent.mock.calls.slice(1)
    expect(calls.every((c) => c[0] === sectionBuilderAgent)).toBe(true)
    expect(calls.map((c) => c[2].callerKey).sort()).toEqual([
      `designer:${id}:1:s1:0`,
      `designer:${id}:1:s2:0`
    ])
    // Each builder sees only its own part of the reference.
    expect(shots.crops).toHaveBeenCalledWith(expect.anything(), 600, [
      { y: 0, height: 500 },
      { y: 500, height: 300 }
    ])
    expect(calls[0]![1].images[0].base64).toBe('CQ==')
    // The planned photo is resolved by its saved address.
    const hero = calls.find((c) => c[1].section.ordinal === 1)![1]
    expect(hero.store.photos.map((p: { url: string }) => p.url)).toEqual([
      'https://img.example/one.jpg'
    ])
    const button = calls.find((c) => c[1].section.ordinal === 2)![1]
    expect(button.block.type).toBe('cta')
    expect(button.block.schema).toMatchObject({ type: 'object' })
    if (step.kind !== 'ready') return
    expect(step.output.sections.map((s) => s.ordinal)).toEqual([1, 2])
    expect(step.output.sections[1]!.html).toContain('Shop the throw')
    expect(step.output.sections[1]!.html).toContain('role="presentation"')
    expect(step.output.limitations).toContain(
      'No gift offered; showing the bestseller.'
    )
    expect(step.progress.designer).toBeNull()
    expect(step.design.html).toContain('data-replica-section="2"')
  })

  it('sends a finished email with findings to its one correction, as before', async () => {
    const first = await planned()
    m.issues.mockReturnValue(['Section 1: Fix the link.'])
    m.agent.mockImplementation(async (_def, sectionInput) =>
      ok({
        ordinal: sectionInput.section.ordinal,
        purpose: 'x',
        mode: 'custom',
        blockJson: '',
        html: '<p>Words</p>',
        note: ''
      })
    )
    const step = await runDesignerStep(db, input(first.progress), ctx)
    expect(step.kind).toBe('repair')
    if (step.kind !== 'repair') return
    expect(step.progress.attempt).toBe(1)
    expect(step.progress.candidate?.sections).toHaveLength(2)
    expect(step.progress.designer).toBeNull()
    expect(replicaCheckpointSchema.safeParse(step.progress).success).toBe(true)
  })

  it('rebuilds an unusable section once with the reason, then stops', async () => {
    const first = await planned()
    m.agent.mockImplementation(async (_def, sectionInput) =>
      sectionInput.section.ordinal === 1
        ? ok({
            ordinal: 1,
            purpose: 'Hero',
            mode: 'custom',
            blockJson: '',
            html: '<p>Hero</p>',
            note: ''
          })
        : ok({
            ordinal: 2,
            purpose: 'Button',
            mode: 'block',
            blockJson: '{"label": 5}',
            html: '',
            note: ''
          })
    )
    const second = (await runDesignerStep(
      db,
      input(first.progress),
      ctx
    )) as Extract<DesignerStep, { kind: 'continue' }>
    expect(second.kind).toBe('continue')
    expect(second.progress.designer!.built.map((b) => b.ordinal)).toEqual([1])
    expect(second.progress.designer!.retries[0]!.reason).toContain(
      'did not fit the block'
    )
    expect(replicaCheckpointSchema.safeParse(second.progress).success).toBe(
      true
    )
    m.agent.mockClear()
    const third = await runDesignerStep(db, input(second.progress), ctx)
    // Only the refused section is rebuilt, told why; a second refusal stops
    // the design and keeps the built section.
    expect(m.agent).toHaveBeenCalledTimes(1)
    expect(m.agent.mock.calls[0]![1].retry).toContain('did not fit the block')
    expect(m.agent.mock.calls[0]![2].callerKey).toBe(`designer:${id}:1:s2:1`)
    expect(third.kind).toBe('blocked')
    if (third.kind !== 'blocked') return
    expect(third.uncertain).toBeFalsy()
    expect(third.message).toContain('Section 2')
    expect(third.progress!.designer!.failed).toEqual([2])
    expect(third.progress!.designer!.built.map((b) => b.ordinal)).toEqual([1])
    expect(replicaCheckpointSchema.safeParse(third.progress).success).toBe(true)
    // The owner's retry gives the refused section a fresh first try.
    m.agent.mockClear()
    await runDesignerStep(db, input(third.progress!), ctx)
    expect(m.agent).toHaveBeenCalledTimes(1)
    expect(m.agent.mock.calls[0]![1].retry).toBeNull()
  })

  it('never repeats a section whose result is unknown', async () => {
    const first = await planned()
    m.agent.mockResolvedValue({
      ok: false,
      code: 'timeout',
      runId: 'r',
      billing: 'unknown'
    })
    const step = await runDesignerStep(db, input(first.progress), ctx)
    expect(step.kind).toBe('blocked')
    if (step.kind === 'blocked') {
      expect(step.uncertain).toBe(true)
      expect(step.progress?.designer?.plan.sections).toHaveLength(2)
    }
  })

  it('keeps finished sections and waits when the model turns a call away unbilled', async () => {
    const first = await planned()
    m.agent.mockImplementation(async (_def, sectionInput) =>
      sectionInput.section.ordinal === 1
        ? ok({
            ordinal: 1,
            purpose: 'Hero',
            mode: 'custom',
            blockJson: '',
            html: '<p>Hero</p>',
            note: ''
          })
        : {
            ok: false,
            code: 'rate_limited',
            runId: 'r',
            billing: 'none',
            settled: true,
            retryAfterSeconds: 20
          }
    )
    const step = await runDesignerStep(db, input(first.progress), ctx)
    expect(step.kind).toBe('continue')
    if (step.kind !== 'continue') return
    expect(step.retryAfterSeconds).toBe(20)
    expect(step.progress.designer!.built.map((b) => b.ordinal)).toEqual([1])
  })

  it('does not move the plan onto another photo when the photos are renumbered', async () => {
    const first = await planned()
    // A new photo was tagged meanwhile: it is now P1, the planned one P2.
    m.photos.mockResolvedValue({
      photos: [
        photo(1, 'https://img.example/new.jpg'),
        photo(2, 'https://img.example/one.jpg')
      ],
      cutoutLinks: {},
      cutoutPaths: new Set()
    })
    m.agent.mockImplementation(async (_def, sectionInput) =>
      ok({
        ordinal: sectionInput.section.ordinal,
        purpose: 'x',
        mode: 'custom',
        blockJson: '',
        html: '<p>Words</p>',
        note: ''
      })
    )
    await runDesignerStep(db, input(first.progress), ctx)
    const hero = m.agent.mock.calls.find((c) => c[1].section?.ordinal === 1)![1]
    expect(hero.store.photos.map((p: { url: string }) => p.url)).toEqual([
      'https://img.example/one.jpg'
    ])
  })
})

describe('fitPlan', () => {
  it('keeps exactly one entry per reference section, in order', () => {
    const p = plan()
    const fitted = fitPlan(
      {
        ...p,
        sections: [
          p.sections[1]!,
          p.sections[1]!,
          { ...p.sections[0]!, ordinal: 9 }
        ]
      },
      reference,
      [],
      [],
      store.brand
    )
    expect(fitted.sections.map((s) => s.ordinal)).toEqual([1, 2])
    expect(fitted.sections[0]!.build).toBe('custom')
    expect(fitted.sections[1]!.block).toBe('cta')
  })

  it('turns a block plan without a block into a custom section', () => {
    const p = plan()
    const fitted = fitPlan(
      {
        ...p,
        sections: [p.sections[0]!, { ...p.sections[1]!, block: null }]
      },
      reference,
      [],
      [],
      store.brand
    )
    expect(fitted.sections[1]!.build).toBe('custom')
  })
})

describe('sectionHtml', () => {
  it('uses the custom HTML when a block answer does not fit but HTML came too', () => {
    const p = plan().sections[1]!
    const result = sectionHtml(
      p,
      {
        ordinal: 2,
        purpose: 'x',
        mode: 'block',
        blockJson: 'not json',
        html: '<p>Fallback</p>',
        note: ''
      },
      store.brand
    )
    expect(result).toEqual({ ok: true, html: '<p>Fallback</p>', via: 'custom' })
  })

  it('refuses an empty section and an oversized one', () => {
    const p = plan().sections[0]!
    const empty = sectionHtml(
      p,
      {
        ordinal: 1,
        purpose: 'x',
        mode: 'custom',
        blockJson: '',
        html: ' ',
        note: ''
      },
      store.brand
    )
    expect(empty.ok).toBe(false)
    const big = sectionHtml(
      p,
      {
        ordinal: 1,
        purpose: 'x',
        mode: 'custom',
        blockJson: '',
        html: `<p>${'a'.repeat(10001)}</p>`,
        note: ''
      },
      store.brand
    )
    expect(big.ok).toBe(false)
  })
})

describe('section HTML budget', () => {
  it('shares the email budget between its sections', async () => {
    const { sectionHtmlBudget } = await import('./run')
    expect(sectionHtmlBudget(2)).toBe(10000)
    expect(sectionHtmlBudget(10)).toBe(3600)
    expect(sectionHtmlBudget(40)).toBe(900)
  })

  it('asks for a shorter section when it is well over its share', () => {
    const p = plan().sections[0]!
    const answer = {
      ordinal: 1,
      purpose: 'x',
      mode: 'custom' as const,
      blockJson: '',
      html: `<p>${'a'.repeat(5600)}</p>`,
      note: ''
    }
    const refused = sectionHtml(p, answer, store.brand, 4000)
    expect(refused.ok).toBe(false)
    if (!refused.ok) expect(refused.reason).toContain('keep it under 4000')
    expect(sectionHtml(p, answer, store.brand, 5000).ok).toBe(true)
  })
})

describe('Designer v2 review fixes', () => {
  const custom = (ordinal: number, html = '<p>Words</p>') =>
    ok({ ordinal, purpose: 'x', mode: 'custom', blockJson: '', html, note: '' })

  it('builds sections at no more than medium thinking, the plan at the admin choice', async () => {
    const ai =
      vi.fn<(call: { request: { reasoningEffort?: string } }) => never>()
    const c = {
      ...ctx,
      ai: ai as unknown as AiCall,
      reasoning: 'high' as const
    }
    m.agent.mockResolvedValueOnce(ok(plan()))
    const first = (await runDesignerStep(db, input(), c)) as Extract<
      DesignerStep,
      { kind: 'continue' }
    >
    const request = { request: { maxOutputTokens: 100 } } as never
    await m.agent.mock.calls[0]![2].ai(request)
    m.agent.mockImplementation(async (_d, si) => custom(si.section.ordinal))
    await runDesignerStep(db, input(first.progress), c)
    await m.agent.mock.calls[1]![2].ai(request)
    expect(
      ai.mock.calls.map((call) => call[0].request.reasoningEffort)
    ).toEqual(['high', 'medium'])
  })

  it('rebuilds a section once when its answer came back in the wrong shape', async () => {
    const first = await planned()
    m.agent.mockImplementation(async (_d, si) =>
      si.section.ordinal === 1
        ? custom(1)
        : { ok: false, code: 'invalid_output', runId: 'r' }
    )
    const step = await runDesignerStep(db, input(first.progress), ctx)
    expect(step.kind).toBe('continue')
    if (step.kind !== 'continue') return
    expect(step.progress.designer!.retries[0]).toMatchObject({ ordinal: 2 })
    expect(step.progress.designer!.retries[0]!.reason).toContain('format')
  })

  it('keeps going when the allowance was full only while other sections held it', async () => {
    const first = await planned()
    m.agent.mockImplementation(async (_d, si) =>
      si.section.ordinal === 1
        ? custom(1)
        : { ok: false, code: 'cap_reached', runId: 'r', billing: 'none' }
    )
    const step = await runDesignerStep(db, input(first.progress), ctx)
    expect(step.kind).toBe('continue')
    // A step that built nothing stops, keeping what it has.
    m.agent.mockResolvedValue({
      ok: false,
      code: 'cap_reached',
      runId: 'r',
      billing: 'none'
    })
    if (step.kind !== 'continue') return
    const stop = await runDesignerStep(db, input(step.progress), ctx)
    expect(stop.kind).toBe('blocked')
    if (stop.kind === 'blocked')
      expect(stop.progress!.designer!.built).toHaveLength(1)
  })

  it('does not stop a build because the catalog changed after the plan', async () => {
    const first = await planned()
    m.store.mockResolvedValue({
      ...store,
      sample: false,
      brand: { ...store.brand, accent: '#b88a3b' }
    })
    m.agent.mockImplementation(async (_d, si) => custom(si.section.ordinal))
    const step = await runDesignerStep(db, input(first.progress), ctx)
    expect(step.kind).toBe('ready')
  })

  it('tells a builder when it sees the whole reference instead of its section', async () => {
    const first = await planned()
    shots.crops.mockRejectedValueOnce(new Error('no browser'))
    m.agent.mockImplementation(async (_d, si) => custom(si.section.ordinal))
    await runDesignerStep(db, input(first.progress), ctx)
    const sent = m.agent.mock.calls.slice(1).map((c) => c[1])
    expect(sent.every((v) => v.reference.picture === 'full')).toBe(true)
    expect(sent[0].images[0].base64).toBe('AAAA')
  })

  it('sends the longest sections back once to be shorter when the email is too long', async () => {
    const first = await planned()
    const d0 = first.progress.designer!
    const sections = Array.from({ length: 6 }, (_, i) => ({
      ...d0.plan.sections[0]!,
      ordinal: i + 1
    }))
    const built = sections.map((s, i) => ({
      ordinal: s.ordinal,
      purpose: 'x',
      html: `<p>${'a'.repeat(i === 2 ? 9500 : 8000)}</p>`,
      via: 'custom' as const,
      note: ''
    }))
    const tooLong = {
      ...first.progress,
      designer: { ...d0, plan: { ...d0.plan, sections }, built }
    }
    m.agent.mockClear()
    const step = await runDesignerStep(db, input(tooLong), ctx)
    expect(m.agent).not.toHaveBeenCalled()
    expect(step.kind).toBe('continue')
    if (step.kind !== 'continue') return
    const d = step.progress.designer!
    // The longest goes first; only as many as needed.
    expect(d.shortened[0]).toBe(3)
    expect(d.built.length).toBe(6 - d.shortened.length)
    expect(d.retries.map((r) => r.ordinal)).toEqual(d.shortened)
    expect(d.retries[0]!.reason).toContain('much shorter')
    expect(replicaCheckpointSchema.safeParse(step.progress).success).toBe(true)
    // A section already shortened is never sent back again.
    const again = await runDesignerStep(
      db,
      input({
        ...tooLong,
        designer: { ...tooLong.designer, shortened: [1, 2, 3, 4, 5, 6] }
      }),
      ctx
    )
    expect(again.kind).toBe('blocked')
  })
})

describe('model-side formats and the fallback (15 Dec 2026 fix)', () => {
  it('sends Gemini only plain formats: no patterns, nullable choices or length limits', async () => {
    const plain = (v: unknown) => {
      const text = JSON.stringify(v)
      for (const word of [
        'pattern',
        'anyOf',
        'oneOf',
        'maxLength',
        'minLength',
        'maxItems',
        'minItems',
        '"null"',
        '$schema',
        'additionalProperties'
      ])
        expect(text).not.toContain(word)
    }
    plain(designPlanAgent.schema!.definition)
    plain(sectionBuilderAgent.schema!.definition)
  })

  it('turns an untidy plan answer into a valid plan instead of refusing it', async () => {
    const { planAnswerSchema, toPlan } = await import('./agents')
    const answer = planAnswerSchema.parse({
      subject: '  ' + 'S'.repeat(300),
      preview: '',
      look: {
        headingPx: 90,
        bodyPx: 'x',
        button: 'wavy',
        corners: 4,
        notes: 'n'
      },
      sections: [
        {
          ordinal: 2,
          purpose: 'P'.repeat(150),
          build: 'block',
          block: 'none',
          content: '',
          swap: 'Instagram icons → brand line',
          photos: ['P1', 'P2', 'P3', 'P4', 'P5'],
          products: [],
          background: 'teal'
        },
        {
          ordinal: 99,
          purpose: 'x',
          build: 'custom',
          block: 'none',
          content: 'c',
          swap: '',
          photos: [],
          products: [],
          background: ''
        }
      ],
      limitations: ['a', '', 'b']
    })
    const p = toPlan(answer, 'Your campaign')
    expect(p.subject).toHaveLength(120)
    expect(p.preview).toBe(p.subject)
    expect(p.look).toMatchObject({ headingPx: 56, bodyPx: 16, button: 'solid' })
    expect(p.sections).toHaveLength(1)
    expect(p.sections[0]).toMatchObject({
      ordinal: 2,
      build: 'custom',
      block: null,
      background: null
    })
    expect(p.sections[0]!.purpose).toHaveLength(100)
    expect(p.sections[0]!.photos).toHaveLength(4)
    expect(p.limitations).toEqual(['a', 'b'])
  })

  it('falls back to the one-call designer when the model refuses the plan unbilled', async () => {
    m.agent.mockResolvedValueOnce({
      ok: false,
      code: 'rejected_request',
      runId: 'r',
      billing: 'none',
      settled: true
    })
    const step = await runDesignerStep(db, input(), ctx)
    expect(step.kind).toBe('continue')
    if (step.kind !== 'continue') return
    expect(step.progress.designerOff).toBe(true)
    expect(step.progress.designer).toBeNull()
    expect(designerApplies(step.progress, reference, {})).toBe(false)
    expect(replicaCheckpointSchema.safeParse(step.progress).success).toBe(true)
  })

  it('falls back when every section request is refused unbilled', async () => {
    const first = await planned()
    m.agent.mockResolvedValue({
      ok: false,
      code: 'rejected_request',
      runId: 'r',
      billing: 'none',
      settled: true
    })
    const step = await runDesignerStep(db, input(first.progress), ctx)
    expect(step.kind).toBe('continue')
    if (step.kind === 'continue') expect(step.progress.designerOff).toBe(true)
  })

  it('still stops for the allowance and waits when busy, instead of falling back', async () => {
    m.agent.mockResolvedValueOnce({
      ok: false,
      code: 'cap_reached',
      runId: 'r',
      billing: 'none',
      settled: true
    })
    expect((await runDesignerStep(db, input(), ctx)).kind).toBe('blocked')
    m.agent.mockResolvedValueOnce({
      ok: false,
      code: 'rate_limited',
      runId: 'r',
      billing: 'none',
      settled: true,
      retryAfterSeconds: 20
    })
    const busy = await runDesignerStep(db, input(), ctx)
    expect(busy.kind).toBe('blocked')
    if (busy.kind === 'blocked') expect(busy.retryAfterSeconds).toBe(20)
  })
})
