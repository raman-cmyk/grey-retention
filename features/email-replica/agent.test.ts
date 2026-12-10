// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { replicaAgent, replicaRepairAgent, type ReplicaInput } from './agent'
import { referenceSectionBlueprint } from './section-blueprint'
import { sampleStoreSource } from '@/features/email/build/ports'
import { sectionEmail } from '@/features/competitors/inbox/sections'
import { geminiEstimateMicro } from '@/lib/providers/gemini-pricing'

async function input(): Promise<ReplicaInput> {
  const store = await sampleStoreSource.read(
    '00000000-0000-4000-8000-000000000001'
  )
  const html =
    '<table><tr><td>' +
    '<span title="long unused source attribute">Decorative source words</span>'.repeat(
      90
    ) +
    '</td><td width="42%"><a href="https://source.example/last-product"><img src="https://source.example/last.jpg" width="180" height="240">Final CTA</a></td></tr></table>'
  return {
    request: {
      source: 'library',
      id: '00000000-0000-4000-8000-000000000001',
      title: 'Own email',
      brief: 'Preserve the reference design.',
      plannedDate: null
    },
    reference: {
      html,
      sections: [
        { ordinal: 1, html, blueprint: referenceSectionBlueprint(html) }
      ],
      visualMap: ['Visual 1: complete reference'],
      layout: {
        width: 600,
        height: 500,
        sections: [
          {
            ordinal: 1,
            x: 0,
            y: 0,
            width: 600,
            height: 500,
            columns: 2,
            images: [],
            headings: [],
            buttons: [],
            textLength: 100
          }
        ]
      }
    },
    images: [
      { mediaType: 'image/jpeg', base64: 'c3ludGhldGljLXNjcmVlbnNob3Q=' }
    ],
    store,
    offers: { maxDiscountPercent: 0, codes: [] },
    repair: null
  }
}

describe('replica specialist handoffs', () => {
  it('keeps the end of a long section in structural evidence without paying for duplicate archived HTML', async () => {
    const data = await input()
    const task = JSON.parse(replicaAgent.task(data))
    expect(data.reference.sections[0]!.html.length).toBeGreaterThan(2000)
    expect(task.reference.html).toBeNull()
    expect(task.reference.sections[0].html).toBe('')
    expect(task.reference.sections[0].blueprint.layout).toContain('width="42%"')
    expect(task.reference.sections[0].blueprint.layout).toContain(
      'width="180" height="240"'
    )
    expect(task.reference.layout).toEqual(data.reference.layout)
    expect(JSON.stringify(task)).not.toContain('https://source.example')
    expect(replicaAgent.images!(data)).toHaveLength(1)
  })
  it('retains backward-compatible source evidence when no blueprint exists', async () => {
    const data = await input()
    delete data.reference.sections[0]!.blueprint
    const task = JSON.parse(replicaAgent.task(data))
    expect(task.reference.html).toBe(data.reference.html)
    expect(task.reference.sections[0].html).toHaveLength(2000)
  })
  it('retains structural evidence in a text-only correction without resending pictures or archived source', async () => {
    const data = await input()
    data.repair = {
      candidate: {
        subject: 'Keep subject',
        preview: 'Keep preview',
        sections: [
          { ordinal: 1, purpose: 'Products', html: '<h1>Own product</h1>' }
        ],
        limitations: []
      },
      issues: ['Section 1: Use the correct product URL.']
    }
    const task = JSON.parse(replicaRepairAgent.task(data))
    expect(task.repair_ordinals).toEqual([1])
    expect(task.reference.sections[0].blueprint).toEqual(
      data.reference.sections[0]!.blueprint
    )
    expect(task.reference.layout).toEqual(data.reference.layout)
    expect(task.reference.html).toBeNull()
    expect(task.reference.sections[0].html).toBe('')
    expect(task.repair.candidate).toEqual(data.repair.candidate)
    expect(replicaRepairAgent.images!(data)).toEqual([])
    expect(JSON.stringify(task)).not.toContain('synthetic-screenshot')
  })
  it('retains the source screenshot for a measured geometry correction', async () => {
    const data = await input()
    data.repair = {
      candidate: {
        subject: 'Keep subject',
        preview: 'Keep preview',
        sections: [
          { ordinal: 1, purpose: 'Products', html: '<h1>Own product</h1>' }
        ],
        limitations: []
      },
      issues: [
        'Section 1: restore its relative height and whitespace within the email.'
      ]
    }
    expect(replicaRepairAgent.images!(data)).toEqual(data.images)
  })
  it('sends only affected sections to a local repair while preserving full-canvas coordinates', async () => {
    const data = await input()
    const ordinals = [2, 4, 8]
    const original = data.reference.sections[0]!
    const measured = data.reference.layout!.sections![0]!
    data.reference.sections = ordinals.map((ordinal) => ({
      ...original,
      ordinal
    }))
    data.reference.layout = {
      ...data.reference.layout!,
      height: 1500,
      sections: ordinals.map((ordinal, index) => ({
        ...measured,
        ordinal,
        y: index * 500
      }))
    }
    data.repair = {
      candidate: {
        subject: 'Preserve this subject',
        preview: 'Preserve this preview',
        sections: ordinals.map((ordinal) => ({
          ordinal,
          purpose: 'Product feature',
          html: `<p>${ordinal === 4 ? 'Correct this product link.' : `UNTOUCHED-${ordinal} `.repeat(400)}</p>`
        })),
        limitations: []
      },
      issues: ['Section 4: Use the matching product URL.']
    }
    const before = JSON.stringify(data)
    const completeTask = replicaAgent.task(data)
    const serialized = replicaRepairAgent.task(data)
    const task = JSON.parse(serialized)
    expect(task.repair_ordinals).toEqual([4])
    expect(task.selected_context).toEqual({
      mode: 'selected_sections',
      total_sections: 3,
      supplied_ordinals: [4],
      coordinates: 'full_reference_canvas'
    })
    expect(
      task.repair.candidate.sections.map(
        (section: { ordinal: number }) => section.ordinal
      )
    ).toEqual([4])
    expect(
      task.reference.sections.map(
        (section: { ordinal: number }) => section.ordinal
      )
    ).toEqual([4])
    expect(task.reference.layout).toMatchObject({
      width: 600,
      height: 1500,
      sections: [{ ordinal: 4, y: 500 }]
    })
    expect(task.reference.layout.sections).toHaveLength(1)
    expect(task.repair.candidate.subject).toBe(data.repair.candidate.subject)
    expect(task.repair.candidate.preview).toBe(data.repair.candidate.preview)
    expect(serialized).not.toContain('UNTOUCHED-')
    expect(serialized.length).toBeLessThan(completeTask.length / 2)
    expect(JSON.stringify(data)).toBe(before)
  })
  it('keeps the complete candidate when any finding is global', async () => {
    const data = await input()
    data.reference.sections.push({ ...data.reference.sections[0]!, ordinal: 2 })
    data.repair = {
      candidate: {
        subject: 'Subject',
        preview: 'Preview',
        sections: [
          { ordinal: 1, purpose: 'Hero', html: '<h1>Keep all</h1>' },
          { ordinal: 2, purpose: 'Product', html: '<p>Keep this too</p>' }
        ],
        limitations: []
      },
      issues: [
        'Section 2: Use the correct product link.',
        'Reduce redundant markup.'
      ]
    }
    const task = JSON.parse(replicaRepairAgent.task(data))
    expect(task.repair_ordinals).toEqual([])
    expect(task.selected_context.mode).toBe('complete_email')
    expect(task.selected_context.supplied_ordinals).toEqual([1, 2])
    expect(task.repair.candidate).toEqual(data.repair.candidate)
    expect(task.reference.sections).toHaveLength(2)
  })
})

async function fixture(html: string): Promise<ReplicaInput> {
  const store = await sampleStoreSource.read('synthetic')
  return {
    request: {
      source: 'library',
      id: '00000000-0000-4000-8000-000000000001',
      title: 'Reference campaign',
      brief: 'Keep every section and its layout.',
      plannedDate: null
    },
    reference: {
      html,
      sections: sectionEmail(html).sections.map(({ ordinal, html }) => ({
        ordinal,
        html
      })),
      visualMap: ['Visual 1: complete email from top to bottom.']
    },
    images: [{ mediaType: 'image/jpeg', base64: 'c3ludGhldGljLWltYWdl' }],
    store,
    offers: { maxDiscountPercent: 0, codes: [] },
    repair: null
  }
}

function previousTask(input: ReplicaInput) {
  return JSON.stringify({
    ...input,
    images: undefined,
    reference: {
      ...input.reference,
      html:
        input.reference.html && input.reference.html.length <= 80000
          ? input.reference.html
          : null,
      sections: input.reference.sections.map((section) => ({
        ...section,
        html: section.html
          .replace(
            /data:image\/[^;]+;base64,[a-zA-Z0-9+/=]+/g,
            '[embedded picture]'
          )
          .slice(0, 2000)
      }))
    }
  })
}

describe('reference design prompt input cost', () => {
  it('sends complete section geometry once and preserves the full visual input', async () => {
    const rows = Array.from(
      { length: 16 },
      (_, i) =>
        `<tr><td align="${i % 2 ? 'left' : 'center'}" style="padding:32px;background-color:#eeeeee"><h2>Reference section ${i}</h2><table role="presentation" width="100%"><tr><td width="50%"><img src="https://source.example/${i}.jpg" width="280" height="320" alt="Reference product"></td><td width="50%"><p>${'A complete line of reference copy. '.repeat(8)}</p></td></tr></table></td></tr>`
    ).join('')
    const input = await fixture(
      `<html><head><style>@media(max-width:480px){td{padding:16px}}</style></head><body><table width="600">${rows}</table></body></html>`
    )
    expect(input.reference.sections).toHaveLength(16)
    const before = previousTask(input)
    const after = replicaAgent.task(input)
    const task = JSON.parse(after)
    expect(Buffer.byteLength(after)).toBeLessThan(
      Buffer.byteLength(before) * 0.7
    )
    expect(
      geminiEstimateMicro('gemini-3.8-flash', after, 10000, 1)
    ).toBeLessThan(geminiEstimateMicro('gemini-3.8-flash', before, 10000, 1))
    expect(task.reference.sectionAttribute).toBe('data-gr-section')
    expect(task.reference.sections).toEqual(
      input.reference.sections.map(({ ordinal }) => ({ ordinal, html: '' }))
    )
    for (let i = 0; i < 16; i++) {
      expect(task.reference.html).toContain(`data-gr-section="${i + 1}"`)
      expect(task.reference.html).toContain(`Reference section ${i}`)
      expect(task.reference.html).toContain(`https://source.example/${i}.jpg`)
    }
    expect(task.reference.html).toContain('@media(max-width:480px)')
    expect(task.reference.html).toContain('width="50%"')
    expect(task.reference.visualMap).toEqual(input.reference.visualMap)
    expect(replicaAgent.images!(input)).toBe(input.images)
    expect(task.request).toEqual(input.request)
    expect(task.store).toEqual(input.store)
    expect(replicaAgent.maxOutputTokens).toBe(10000)
    expect(replicaAgent.purpose).toBe('plan')
  })

  it('retains the existing excerpts when cached section boundaries differ', async () => {
    const input = await fixture('<table><tr><td>Original</td></tr></table>')
    input.reference.sections = [{ ordinal: 1, html: '<p>Saved section</p>' }]
    const task = JSON.parse(replicaAgent.task(input))
    expect(task.reference.html).toBe(input.reference.html)
    expect(task.reference.sections).toEqual(input.reference.sections)
    expect(task.reference.sectionAttribute).toBeUndefined()
  })

  it('keeps incomplete blueprint and measured layout evidence when raw geometry can be deduplicated', async () => {
    const data = await fixture(
      '<table width="600"><tr><td><h1>Full geometry</h1><img src="https://source.example/photo.jpg" width="280" height="320"></td></tr></table>'
    )
    const section = data.reference.sections[0]!
    section.blueprint = {
      ...referenceSectionBlueprint(section.html),
      truncated: true
    }
    data.reference.layout = { width: 600, height: 800, sections: [] }
    const task = JSON.parse(replicaAgent.task(data))
    expect(task.reference.sectionAttribute).toBe('data-gr-section')
    expect(task.reference.html).toContain('data-gr-section="1"')
    expect(task.reference.html).toContain('height="320"')
    expect(task.reference.sections[0]).toEqual({ ...section, html: '' })
    expect(task.reference.layout).toEqual(data.reference.layout)
    expect(replicaAgent.images!(data)).toBe(data.images)
  })

  it('retains bounded section excerpts and the complete visual input for oversized source HTML', async () => {
    const input = await fixture(
      `<table width="600"><tr><td><p>${'Reference content. '.repeat(5000)}</p></td></tr></table>`
    )
    const task = JSON.parse(replicaAgent.task(input))
    expect(input.reference.html!.length).toBeGreaterThan(80000)
    expect(task.reference.html).toBeNull()
    expect(task.reference.sections).toEqual(
      input.reference.sections.map((section) => ({
        ordinal: section.ordinal,
        html: section.html.slice(0, 2000)
      }))
    )
    expect(task.reference.visualMap).toEqual(input.reference.visualMap)
    expect(replicaAgent.images!(input)).toBe(input.images)
  })

  it('omits embedded picture bytes from the text while preserving dimensions and the screenshot', async () => {
    const data = 'aW1hZ2U='.repeat(500)
    const input = await fixture(
      `<table><tr><td><img src="data:image/png;base64,${data}" width="600" height="900" alt="Complete reference"></td></tr></table>`
    )
    const task = replicaAgent.task(input)
    expect(task).not.toContain(data)
    expect(task).toContain('[embedded picture]')
    expect(JSON.parse(task).reference.html).toContain('height="900"')
    expect(replicaAgent.images!(input)).toBe(input.images)
  })

  it('keeps every candidate section on repair and never resends source markup', async () => {
    const input = await fixture('<table><tr><td>Original</td></tr></table>')
    input.repair = {
      candidate: {
        subject: 'Our complete campaign',
        preview: 'Explore the collection',
        sections: [{ ordinal: 1, purpose: 'Hero', html: '<h1>Our brand</h1>' }],
        limitations: []
      },
      issues: ['Preserve the subject and fix the brand color.']
    }
    const task = JSON.parse(replicaRepairAgent.task(input))
    expect(task.reference.html).toBeNull()
    expect(task.reference.sections).toEqual([{ ordinal: 1, html: '' }])
    expect(task.repair).toEqual(input.repair)
    expect(replicaRepairAgent.maxOutputTokens).toBe(10000)
    expect(replicaRepairAgent.purpose).toBe('copy')
  })
})
