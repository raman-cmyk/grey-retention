// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { replicaAgent, replicaRepairAgent, type ReplicaInput } from './agent'
import { referenceSectionBlueprint } from './section-blueprint'
import { sampleStoreSource } from '@/features/email-build/ports'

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
