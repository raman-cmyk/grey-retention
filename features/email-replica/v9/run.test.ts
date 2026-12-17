// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { InMemoryRunLog } from '@/features/agents/runtime'
import { captureDocument } from '../capture'
import {
  runV9Design,
  type V9Backend,
  type V9Context,
  type V9Reference
} from './run'
import type { V9Brand } from './preflight'
import {
  anthropicEstimateMicro,
  claudeDesignModel
} from '@/lib/providers/anthropic'
import { v9MapAgent } from './prompts'
import { guardedV9Policy, sonnetV9Policy } from './budget'
import { V9CompileError } from './compile'
import { V9FileReceipts } from './file-receipts'
import { positionIssues } from './geometry'
import { v9ProofImages } from './proof-images'
import { captureV9Image, cutV9Section } from './raster'
import {
  measuredV9Typography,
  prepareV9Redraw,
  referenceV9FontFaces,
  v9RedrawHtml
} from './redraw'
import sharp from 'sharp'

vi.mock('server-only', () => ({}))

const tenant = '00000000-0000-4000-8000-000000000001'
const design = '00000000-0000-4000-8000-000000000002'
const image = {
  base64: 'iVBORw0KGgoAAAANSUhEUg==',
  mediaType: 'image/png' as const
}
const reference: V9Reference = {
  digest: 'fixture-digest',
  reference_type: 'image',
  canvas_width_px: 600,
  total_height_px: 200,
  capture_scale: 2,
  evidence: { words: [] },
  images: [image]
}
const site = 'https://brand.example'
const fonts = [
  {
    role: 'heading',
    value: 'Test Serif',
    files: [
      {
        family: 'Test Serif',
        url: site + '/heading.woff2',
        weight: 400,
        italic: false
      },
      {
        family: 'Test Serif',
        url: site + '/heading-bold.woff2',
        weight: 700,
        italic: false
      }
    ]
  },
  { role: 'body', value: 'Arial', files: [] },
  { role: 'accent', value: 'Georgia' }
]
const brand: V9Brand = {
  evidence: {
    fonts,
    palette: [{ role: 'ink', hex: '#222222' }],
    logos: {
      light_background: site + '/dark.png',
      dark_background: site + '/light.png'
    },
    products: [
      {
        id: 'p1',
        name: 'Balm',
        url: site + '/balm',
        price: '$20',
        photos: [site + '/p.png'],
        photo_sha256: 'a'.repeat(64),
        label_text: ['Balm']
      }
    ],
    photos: [
      {
        id: 'photo1',
        url: site + '/p.png',
        kind: 'product',
        text: 'label',
        people: 'none',
        background: 'cream',
        crop: 'whole' as const,
        aspect: 1
      }
    ],
    pages: [site],
    approved_offers: [],
    colour_rules: []
  },
  images: [image]
}
const task = {
  brief: 'Feature the balm.',
  featured_products: ['p1'],
  colour_mode: 'brand' as const,
  canvas_width_px: 600
}
const map = {
  canvas_width_px: 600,
  total_height_px: 200,
  sections: [
    {
      ordinal: 1,
      top_px: 0,
      bottom_px: 200,
      name: 'Hero',
      summary: 'A headline and photo.'
    }
  ],
  design_system: {},
  defining_details: ['A wide photo']
}
const section = {
  ordinal: 1,
  canvas_width_px: 600,
  height_px: 200,
  defining_details: ['A wide photo'],
  layers: [],
  layout: { rows: [{ height_px: 200, cells: [] }], overlays: [] },
  nodes: [
    {
      id: 's1-card',
      kind: 'card',
      source: 'pixel' as const,
      box_px: { x: 18, y: 20, w: 175, h: 162 },
      style: {}
    }
  ],
  image_slots: [
    {
      slot_id: 'hero',
      node_id: 's1-card',
      box_px: { w: 175, h: 162 },
      design: {},
      reference_shows: 'Catalog product',
      needs: { packshot: true }
    }
  ],
  vectors: [],
  unresolved: []
}
const build = {
  subject: 'Balm',
  preview: 'Meet the balm.',
  sections: [{ ordinal: 1, purpose: 'Hero', html: '<h1>Balm</h1>' }],
  bakes: [],
  limitations: []
}
const passes = {
  pass: true,
  overall_score: 92,
  defining_details_check: [],
  sections: [{ ordinal: 1, score: 92, issues: [] }],
  asset_actions: [],
  content_flags: [],
  product_audit: ['subject', 'preview', 'section:1'].map((surface) => ({
    surface,
    problems: [],
    claims: []
  }))
}
const replies: Record<string, unknown> = {
  'reference-v9-map': map,
  'reference-v9-section': section,
  'reference-v9-proof': {
    clean: true,
    section_map: section,
    changes: [],
    ignored: []
  },
  'reference-v9-photos': {
    assignments: [
      {
        slot_id: 'hero',
        decision: 'use',
        photo_id: null,
        product_id: 'p1',
        treatment: '',
        crop: null,
        score: 95,
        why: 'Verified catalog packshot.',
        gaps: '',
        alternatives: []
      }
    ],
    product_swaps: [],
    tag_corrections: [],
    missing_photo_types: []
  },
  'reference-v9-build': build,
  'reference-v9-review': passes
}
const folders: string[] = []
async function setup() {
  const folder = await mkdtemp(join(tmpdir(), 'gros-v9-'))
  folders.push(folder)
  const receipts = new V9FileReceipts(folder)
  const backend = {
    receipts,
    readProvenMap: vi.fn<V9Backend['readProvenMap']>(async () => null),
    saveProvenMap: vi.fn<V9Backend['saveProvenMap']>(async () => {}),
    cut: vi.fn(async () => ({
      evidence: { top_px: 0, bottom_px: 200 },
      images: [image]
    })),
    prove: vi.fn<V9Backend['prove']>(async () => ({
      evidence: {},
      images: [image],
      similarity: 99,
      matches: true
    })),
    generate: vi.fn(),
    fallback: vi.fn(),
    repairAssets: vi.fn(),
    assets: vi.fn(async () => ({})),
    render: vi.fn(async () => ({
      evidence: {},
      images: [image],
      checks_pass: true
    }))
  } satisfies V9Backend
  const ai = vi.fn<V9Context['ai']>(async (call) => ({
    ok: true,
    content: replies[call.promptKey!],
    provider: 'anthropic',
    model: 'claude-opus-5-5',
    inputTokens: 50,
    outputTokens: 20,
    costMicro: 600,
    settled: true
  }))
  return {
    backend,
    ai,
    tenant,
    design,
    revision: 1,
    preparationAi: ai,
    log: new InMemoryRunLog(),
    memory: { rulesFor: async () => [], brandBook: async () => null }
  }
}

beforeEach(() => {
  vi.stubEnv('AI_DEFAULT_PROVIDER', '')
  vi.stubEnv('ANTHROPIC_API_KEY', 'fixture-key-never-dispatched')
})

afterEach(async () => {
  vi.unstubAllEnvs()
  for (const folder of folders.splice(0))
    await rm(folder, { recursive: true, force: true })
})

describe('GROS v9 prompt sequence', () => {
  it('proves the map before matching and submits one fresh build and review call', async () => {
    const ctx = await setup()
    await expect(
      runV9Design(reference, brand, task, ctx)
    ).resolves.toMatchObject({ passed: true })
    expect(ctx.ai.mock.calls.map(([call]) => call.promptKey)).toEqual([
      'reference-v9-map',
      'reference-v9-section',
      'reference-v9-proof',
      'reference-v9-photos',
      'reference-v9-build',
      'reference-v9-review'
    ])
    for (const [index, [call]] of ctx.ai.mock.calls.entries()) {
      const body = JSON.parse(call.request.user)
      expect(body.reference_package.canvas_width_px).toBe(600)
      expect(call.budgetGroup).toEqual({ kind: 'reference-email', id: design })
      if (index < 3) {
        expect(body.brand_package).toBeUndefined()
        expect(body.task.brief).toBeUndefined()
      } else expect(body.brand_package).toEqual(brand.evidence)
    }
    await runV9Design(reference, brand, task, ctx)
    expect(ctx.ai).toHaveBeenCalledTimes(6)
  })

  it('uses Sonnet for prep and preserves allowance for the Opus build and review', async () => {
    const ctx = await setup()
    const preparationAi = vi.fn<V9Context['preparationAi']>(
      ctx.ai.getMockImplementation()!
    )
    const guarded: V9Context = {
      ...ctx,
      preparationAi,
      executionPolicy: guardedV9Policy
    }
    await expect(
      runV9Design(reference, brand, task, guarded)
    ).resolves.toMatchObject({
      passed: true
    })
    expect(preparationAi.mock.calls.map(([call]) => call.promptKey)).toEqual([
      'reference-v9-map',
      'reference-v9-section',
      'reference-v9-proof',
      'reference-v9-photos'
    ])
    expect(preparationAi.mock.calls[0]?.[0].request.maxOutputTokens).toBe(8192)
    for (const [, finishingMicro] of preparationAi.mock.calls)
      expect(finishingMicro).toBeGreaterThan(680000)
    expect(ctx.ai.mock.calls.map(([call]) => call.promptKey)).toEqual([
      'reference-v9-build',
      'reference-v9-review'
    ])
    expect(ctx.ai.mock.calls[0]?.[1]).toBeGreaterThan(200000)
    // A status refresh reads the same receipts rather than buying a second run.
    await runV9Design(reference, brand, task, guarded)
    expect(preparationAi).toHaveBeenCalledTimes(4)
    expect(ctx.ai).toHaveBeenCalledTimes(2)
  })

  it('runs the staged build and review on Sonnet and submits compiler feedback once', async () => {
    const ctx = await setup()
    const preparationAi = vi.fn<V9Context['preparationAi']>(
      ctx.ai.getMockImplementation()!
    )
    ctx.backend.render.mockRejectedValueOnce(
      new V9CompileError(
        'Section 1. Replace the unsupported CSS property "grid".'
      )
    )
    const guarded: V9Context = {
      ...ctx,
      preparationAi,
      executionPolicy: sonnetV9Policy
    }
    await expect(
      runV9Design(reference, brand, task, guarded)
    ).resolves.toMatchObject({
      passed: true
    })
    expect(ctx.ai).not.toHaveBeenCalled()
    expect(preparationAi.mock.calls.map(([call]) => call.promptKey)).toEqual([
      'reference-v9-map',
      'reference-v9-section',
      'reference-v9-proof',
      'reference-v9-photos',
      'reference-v9-build',
      'reference-v9-build',
      'reference-v9-review'
    ])
    const calls = preparationAi.mock.calls
    expect(calls[1]![0].request.images).toHaveLength(1)
    expect(calls[2]![0].request.images).toHaveLength(2)
    expect(
      JSON.parse(calls[5]![0].request.user).work_so_far.rejected_build
    ).toEqual({
      build,
      issue: 'Section 1. Replace the unsupported CSS property "grid".'
    })
    expect(calls[4]![1]).toBeGreaterThan(100000)
    expect(calls[4]![1]).toBeLessThan(200000)
  })

  it('keeps the compiler gate closed if the single Sonnet repair still fails', async () => {
    const ctx = await setup()
    const preparationAi = vi.fn<V9Context['preparationAi']>(
      ctx.ai.getMockImplementation()!
    )
    ctx.backend.render.mockRejectedValue(new V9CompileError('Unsupported CSS'))
    await expect(
      runV9Design(reference, brand, task, {
        ...ctx,
        preparationAi,
        executionPolicy: sonnetV9Policy
      })
    ).rejects.toThrow('Unsupported CSS')
    expect(
      preparationAi.mock.calls.filter(
        ([call]) => call.promptKey === 'reference-v9-build'
      )
    ).toHaveLength(2)
    expect(
      preparationAi.mock.calls.some(
        ([call]) => call.promptKey === 'reference-v9-review'
      )
    ).toBe(false)
  })

  it('keeps scored proof receipts and tries measured typography on a stalled HTML redraw', async () => {
    const ctx = await setup()
    const updated = { ...section, defining_details: ['A checked photo'] }
    const current = ctx.ai.getMockImplementation()!
    const preparationAi = vi.fn<V9Context['preparationAi']>(async (call) =>
      call.promptKey === 'reference-v9-proof'
        ? {
            ok: true,
            provider: 'anthropic',
            model: 'test',
            content: {
              clean: call.callerKey.endsWith('1C-1-2:1'),
              section_map: updated,
              changes: [],
              ignored: []
            },
            costMicro: 0,
            inputTokens: 1,
            outputTokens: 1,
            settled: true
          }
        : current(call)
    )
    const proofImages = { evidence: {}, images: [image] }
    ctx.backend.prove
      .mockResolvedValueOnce({ ...proofImages, similarity: 98, matches: false })
      .mockResolvedValueOnce({ ...proofImages, similarity: 98, matches: false })
      .mockResolvedValueOnce({ ...proofImages, similarity: 100, matches: true })
    await expect(
      runV9Design({ ...reference, reference_type: 'html' }, brand, task, {
        ...ctx,
        preparationAi,
        executionPolicy: sonnetV9Policy
      })
    ).resolves.toMatchObject({ passed: true })
    expect(
      ctx.backend.prove.mock.calls.map(([, measured]) => measured)
    ).toEqual([false, false, true])
    expect(
      preparationAi.mock.calls.filter(
        ([call]) => call.promptKey === 'reference-v9-proof'
      )
    ).toHaveLength(2)
  })

  it('passes large verified redraw crops through the bounded image loader instead of the markup', async () => {
    const sectionWithImage = {
      ...section,
      nodes: [{ ...section.nodes[0]!, slot_id: 'hero' }]
    }
    const png = Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      Buffer.alloc(2_100_000)
    ])
    const result = prepareV9Redraw(sectionWithImage, new Map([['hero', png]]))
    expect(result.html.length).toBeLessThan(1000)
    const ready = await captureDocument(result.html, result.imageFetcher, {
      highDensity: true
    })
    expect(ready.includes('src="data:image/png;base64,')).toBe(true)
    expect(ready.includes('v9-redraw.invalid')).toBe(false)
    const url = result.html.match(
      /https:\/\/v9-redraw\.invalid\/[a-f0-9]+\.png/
    )?.[0]
    expect(url).toBeTruthy()
    const fetched = await result.imageFetcher.fetch(url!, {
      maxBytes: 3_000_000,
      timeoutMs: 1000
    })
    expect(fetched.ok && fetched.bytes === png).toBe(true)
    await expect(
      result.imageFetcher.fetch(url!, {
        maxBytes: 1_000_000,
        timeoutMs: 1000
      })
    ).resolves.toEqual({ ok: false, failure: 'too_large' })
    await expect(
      result.imageFetcher.fetch('https://unowned.example/photo.png', {
        maxBytes: 3_000_000,
        timeoutMs: 1000
      })
    ).resolves.toEqual({ ok: false, failure: 'blocked' })
  })

  it('uses measured fallback fonts for matching text and keeps the mapped box', () => {
    const box = { x: 18, y: 20, w: 175, h: 162 }
    const mapped = {
      ...section,
      nodes: [
        {
          ...section.nodes[0]!,
          ref_text: 'Shop gifts',
          style: { 'font-family': 'Missing Font' }
        }
      ]
    }
    const measured = measuredV9Typography(
      mapped,
      [
        {
          id: 'dom-1',
          kind: 'a',
          parent: null,
          visible: true,
          box: { ...box, y: 120 },
          style: {
            'font-family': '"Fixture Font", Arial, sans-serif',
            'font-size': '12px'
          },
          lines: [{ text: 'Shop gifts', box: { ...box, y: 120 } }],
          pseudo: { before: null, after: null }
        }
      ],
      100
    )
    expect(measured.nodes[0]).toMatchObject({ box_px: box })
    const font =
      '@font-face {font-family: Fixture Font; src:url(https://example.com/font.woff2)}'
    const faces = referenceV9FontFaces(
      `<style>${font} a{font-size:30px}</style><p>Test</p>`
    )
    const html = v9RedrawHtml(measured, new Map(), faces)
    expect(html).toContain(
      'font-family:&quot;Fixture Font&quot;, Arial, sans-serif'
    )
    expect(html).not.toContain('Missing Font')
    expect(html).toMatch(/@font-face/)
    expect(html).not.toContain('font-size:30px')
  })

  it('renders an inspection preview after a stalled Sonnet map without accepting or caching the map', async () => {
    const ctx = await setup()
    const preparationAi = vi.fn<V9Context['preparationAi']>(
      ctx.ai.getMockImplementation()!
    )
    ctx.backend.prove.mockResolvedValue({
      evidence: {},
      images: [image],
      similarity: 97,
      matches: false
    })
    await expect(
      runV9Design(reference, brand, task, {
        ...ctx,
        preparationAi,
        executionPolicy: sonnetV9Policy
      })
    ).resolves.toMatchObject({
      passed: false,
      unprovenSections: [1],
      rendered: { checks_pass: true, product_issues: [] }
    })
    expect(ctx.backend.saveProvenMap).not.toHaveBeenCalled()
    expect(ctx.backend.render).toHaveBeenCalledOnce()
    expect(preparationAi.mock.lastCall?.[0].promptKey).toBe(
      'reference-v9-review'
    )
  })

  it('stops before mapping later sections when the first section fails its redraw', async () => {
    const ctx = await setup()
    const preparationAi = vi.fn<V9Context['preparationAi']>(
      ctx.ai.getMockImplementation()!
    )
    preparationAi.mockResolvedValueOnce({
      ok: true,
      content: {
        ...map,
        total_height_px: 400,
        sections: [
          map.sections[0],
          {
            ordinal: 2,
            top_px: 200,
            bottom_px: 400,
            name: 'Footer',
            summary: 'Links'
          }
        ]
      },
      provider: 'anthropic',
      model: 'test',
      costMicro: 0,
      inputTokens: 1,
      outputTokens: 1,
      settled: true
    })
    ctx.backend.prove.mockResolvedValueOnce({
      evidence: {},
      images: [image],
      similarity: 80,
      matches: false
    })
    await expect(
      runV9Design({ ...reference, total_height_px: 400 }, brand, task, {
        ...ctx,
        preparationAi,
        executionPolicy: guardedV9Policy
      })
    ).rejects.toThrow('has differences and no map correction')
    expect(ctx.backend.cut).toHaveBeenCalledTimes(1)
    expect(preparationAi).toHaveBeenCalledTimes(3)
    expect(ctx.ai).not.toHaveBeenCalled()
  })

  it('records an allowance refusal once and keeps the same design stopped on replay', async () => {
    const ctx = await setup()
    const preparationAi = vi.fn<V9Context['preparationAi']>(
      ctx.ai.getMockImplementation()!
    )
    preparationAi.mockResolvedValueOnce({
      ok: false,
      code: 'cap_reached',
      billing: 'none',
      settled: true
    })
    const guarded: V9Context = {
      ...ctx,
      preparationAi,
      executionPolicy: guardedV9Policy
    }
    await expect(runV9Design(reference, brand, task, guarded)).rejects.toThrow(
      '1A stopped (cap_reached)'
    )
    await expect(runV9Design(reference, brand, task, guarded)).rejects.toThrow(
      '1A stopped (cap_reached)'
    )
    expect(preparationAi).toHaveBeenCalledTimes(1)
    expect(ctx.backend.cut).not.toHaveBeenCalled()
    expect(ctx.ai).not.toHaveBeenCalled()
  })

  it('checks the finishing image envelope before spending on the map', async () => {
    const ctx = await setup()
    await expect(
      runV9Design(reference, { ...brand, images: Array(7).fill(image) }, task, {
        ...ctx,
        executionPolicy: guardedV9Policy
      })
    ).rejects.toThrow('exceed the v9 image allowance')
    expect(ctx.ai).not.toHaveBeenCalled()
  })

  it('fits a dense HTML capture into the real Claude envelope and retains focused measurements', async () => {
    const context = await setup()
    const elements = Array.from({ length: 1000 }, (_, i) => ({
      id: `dom-${i}`,
      kind: 'tr',
      parent: null,
      visible: true,
      box: { x: 0, y: i / 5, w: 600, h: 1 },
      lines: [],
      pseudo: { before: null, after: null },
      style: Object.fromEntries(
        Array.from({ length: 50 }, (_, key) => [
          `property-${key}`,
          'a repeated measured browser CSS value'
        ])
      )
    }))
    const ref = {
      ...reference,
      reference_type: 'html' as const,
      evidence: { html: '<table>Full private source</table>', elements }
    }
    const request = {
      model: claudeDesignModel,
      system: v9MapAgent.instructions,
      user: JSON.stringify(ref.evidence),
      maxOutputTokens: v9MapAgent.maxOutputTokens,
      temperature: v9MapAgent.temperature,
      responseKind: 'json' as const,
      schema: v9MapAgent.schema
    }
    expect(() => anthropicEstimateMicro(claudeDesignModel, request)).toThrow()
    context.backend.cut.mockResolvedValue({
      evidence: { top_px: 0, bottom_px: 80 },
      images: [image]
    })
    context.ai.mockImplementation(async (call) => {
      const packet = JSON.parse(call.request.user).reference_package
      expect(packet.html).toBeUndefined()
      expect(packet.evidence_format).toBe('bounded-v1')
      expect(() =>
        anthropicEstimateMicro(claudeDesignModel, {
          ...call.request,
          model: claudeDesignModel
        })
      ).not.toThrow()
      if (call.promptKey === 'reference-v9-section') {
        expect(packet.focus.measured_elements.length).toBeGreaterThan(0)
        expect(
          packet.focus.measured_elements.every(
            (node: { box: { y: number } }) => node.box.y < 80
          )
        ).toBe(true)
      }
      return {
        ok: true,
        content: replies[call.promptKey!],
        provider: 'anthropic',
        model: claudeDesignModel,
        costMicro: 0,
        inputTokens: 1,
        outputTokens: 1,
        settled: true
      }
    })
    await expect(runV9Design(ref, brand, task, context)).resolves.toMatchObject(
      { passed: true }
    )
  })

  it('retries one confirmed incomplete response and stops after the second bad JSON response', async () => {
    const ctx = await setup()
    const incomplete = {
      ok: false,
      code: 'incomplete',
      billing: 'usage',
      settled: true
    } as const
    ctx.ai.mockResolvedValueOnce(incomplete).mockResolvedValueOnce({
      ok: false,
      code: 'invalid_output',
      billing: 'usage',
      settled: true
    })
    await expect(runV9Design(reference, brand, task, ctx)).rejects.toThrow(
      '1A returned invalid JSON'
    )
    expect(ctx.ai).toHaveBeenCalledTimes(2)
    await expect(runV9Design(reference, brand, task, ctx)).rejects.toThrow(
      '1A returned invalid JSON'
    )
    expect(ctx.ai).toHaveBeenCalledTimes(2)
  })

  it('holds an uncertain outcome and never advances an unproven map', async () => {
    const ctx = await setup()
    ctx.backend.prove.mockResolvedValueOnce({
      evidence: {},
      images: [image],
      similarity: 80,
      matches: false
    })
    await expect(runV9Design(reference, brand, task, ctx)).rejects.toThrow(
      'has differences and no map correction'
    )
    expect(ctx.ai.mock.calls.map(([call]) => call.promptKey)).toEqual([
      'reference-v9-map',
      'reference-v9-section',
      'reference-v9-proof'
    ])
    const uncertain = await setup()
    uncertain.ai.mockResolvedValueOnce({
      ok: false,
      code: 'invalid_output',
      billing: 'unknown',
      settled: false
    })
    await expect(
      runV9Design(reference, brand, task, uncertain)
    ).rejects.toThrow('status must be checked')
    await expect(
      runV9Design(reference, brand, task, uncertain)
    ).rejects.toThrow('status must be checked')
    expect(uncertain.ai).toHaveBeenCalledTimes(1)
  })

  it('checks brand fonts before spending and skips mapping on a proven cache hit', async () => {
    const ctx = await setup()
    await expect(
      runV9Design(
        reference,
        { ...brand, evidence: { ...brand.evidence, fonts: [] } },
        task,
        ctx
      )
    ).rejects.toThrow('brand fonts missing')
    expect(ctx.ai).not.toHaveBeenCalled()
    ctx.backend.readProvenMap.mockResolvedValueOnce({
      map,
      sections: [section]
    })
    await expect(
      runV9Design(reference, brand, task, ctx)
    ).resolves.toMatchObject({ passed: true })
    expect(ctx.ai.mock.calls.map(([call]) => call.promptKey)).toEqual([
      'reference-v9-photos',
      'reference-v9-build',
      'reference-v9-review'
    ])
  })

  it('uses the browser gate and retains the best candidate when repair stalls', async () => {
    const ctx = await setup()
    ctx.backend.readProvenMap.mockResolvedValueOnce({
      map,
      sections: [section]
    })
    ctx.backend.render.mockResolvedValue({
      evidence: { positionIssues: ['Card 24px too wide'] },
      images: [image],
      checks_pass: false
    })
    await expect(
      runV9Design(reference, brand, task, ctx)
    ).resolves.toMatchObject({ passed: false, build })
    expect(ctx.ai.mock.calls.map(([call]) => call.promptKey)).toEqual([
      'reference-v9-photos',
      'reference-v9-build',
      'reference-v9-review',
      'reference-v9-build',
      'reference-v9-review'
    ])
  })

  it('stops before artwork and build if the matcher substitutes the product', async () => {
    const ctx = await setup()
    ctx.backend.readProvenMap.mockResolvedValueOnce({
      map,
      sections: [section]
    })
    ctx.ai.mockResolvedValueOnce({
      ok: true,
      provider: 'gemini',
      model: 'test',
      inputTokens: 20,
      outputTokens: 10,
      costMicro: 100,
      settled: true,
      content: {
        ...(replies['reference-v9-photos'] as object),
        product_swaps: [{ from: 'p1', to: 'p2' }]
      }
    })
    await expect(runV9Design(reference, brand, task, ctx)).rejects.toThrow(
      'cannot substitute'
    )
    expect(ctx.backend.generate).not.toHaveBeenCalled()
    expect(ctx.backend.render).not.toHaveBeenCalled()
  })

  it('does not mark a strong layout ready when the product audit is incomplete', async () => {
    const ctx = await setup()
    ctx.backend.readProvenMap.mockResolvedValueOnce({
      map,
      sections: [section]
    })
    ctx.ai.mockImplementation(async (call) => ({
      ok: true,
      provider: 'anthropic',
      model: 'test',
      inputTokens: 20,
      outputTokens: 10,
      costMicro: 100,
      settled: true,
      content:
        call.promptKey === 'reference-v9-review'
          ? { ...passes, product_audit: [] }
          : replies[call.promptKey!]
    }))
    const result = await runV9Design(reference, brand, task, ctx)
    expect(result.passed).toBe(false)
    expect(result.rendered.product_issues).toContain(
      'Product review is missing the subject, preview or a section.'
    )
  })

  it('reports the actual 199px card at 24px wider than the map', () => {
    expect(
      positionIssues({ map, sections: [section] }, [
        { id: 's1-card', visible: true, box: { x: 18, y: 20, w: 199, h: 162 } }
      ])
    ).toMatchObject([
      {
        problem: 'offset',
        expected: { w: 175 },
        actual: { w: 199 },
        delta: { w: 24 }
      }
    ])
  })

  it('highlights a shifted or resized region and proves an exact redraw at matching density', async () => {
    const svg = (width: number) =>
      Buffer.from(
        `<svg width="600" height="200" xmlns="http://www.w3.org/2000/svg"><rect width="600" height="200" fill="#240914"/><rect x="18" y="20" width="${width}" height="162" fill="#f8dce8"/></svg>`
      )
    const [accurate, wide] = await Promise.all(
      [175, 199].map((w) => sharp(svg(w)).png().toBuffer())
    )
    const matched = await v9ProofImages(accurate!, accurate!, section)
    const difference = await v9ProofImages(accurate!, wide!, section)
    expect(matched).toMatchObject({ similarity: 100, changedPixels: 0 })
    expect(difference.changedPixels).toBe(24 * 162)
    expect(difference.similarity).toBeLessThan(100)
    const red = await sharp(difference.heatmap)
      .extract({ left: 195, top: 35, width: 1, height: 1 })
      .raw()
      .toBuffer()
    expect([...red]).toEqual([255, 0, 0])
  })

  it('uses the unscaled 600px image-only canvas and preserves 40px around each section', async () => {
    const png = await sharp({
      create: { width: 1200, height: 4392, channels: 3, background: '#240914' }
    })
      .png()
      .toBuffer()
    const source = await captureV9Image(png, 600, async () => [
      { text: 'ACCESS', box: { x: 300, y: 2172, w: 80, h: 42 } }
    ])
    expect(source.reference).toMatchObject({
      canvas_width_px: 600,
      total_height_px: 2196,
      capture_scale: 2,
      reference_type: 'image',
      evidence: {
        words: [{ text: 'ACCESS', box: { x: 150, y: 1086, w: 40, h: 21 } }]
      }
    })
    const crop = await cutV9Section(
      source.bytes,
      { top_px: 100, bottom_px: 600 },
      2
    )
    expect(crop.evidence).toEqual({ top_px: 60, bottom_px: 640 })
    const meta = await sharp(
      Buffer.from(crop.images[0]!.base64, 'base64')
    ).metadata()
    expect(meta).toMatchObject({ width: 1200, height: 1160 })
  })
})
