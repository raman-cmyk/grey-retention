import { describe, expect, it } from 'vitest'
import {
  renderedFidelityIssues,
  type RenderedLayout,
  type RenderedSection
} from './rendered-fidelity'
const section = (
  ordinal: number,
  y: number,
  height: number,
  change: Partial<RenderedSection> = {}
): RenderedSection => ({
  ordinal,
  x: 0,
  y,
  width: 600,
  height,
  columns: 1,
  headings: [],
  images: [],
  buttons: [],
  textLength: 80,
  ...change
})
const layout = (sections: RenderedSection[], width = 600): RenderedLayout => ({
  width,
  height: Math.max(...sections.map((s) => s.y + s.height)),
  sections,
  overflow: false
})
describe('independent rendered section geometry checks', () => {
  it('permits copy resizing, mobile stacking and an unmarked legal footer', () => {
    const source = layout([
      section(1, 0, 100),
      section(2, 100, 400, { columns: 2 }),
      section(3, 500, 100)
    ])
    const desktop = layout([
      section(1, 0, 110),
      section(2, 110, 420, { columns: 2 }),
      section(3, 530, 110)
    ])
    desktop.height += 250
    const phone = layout(
      [
        section(1, 0, 100, { width: 375 }),
        section(2, 100, 800, { width: 375 }),
        section(3, 900, 100, { width: 375 })
      ],
      375
    )
    expect(renderedFidelityIssues(source, desktop, phone)).toEqual([])
  })
  it('rejects lost and visually reordered sections even with valid ordinals', () => {
    const source = layout([section(1, 0, 300), section(2, 300, 300)])
    expect(
      renderedFidelityIssues(source, layout([section(1, 0, 600)]))
    ).toContainEqual(
      expect.stringContaining('every measured reference section')
    )
    expect(
      renderedFidelityIssues(
        source,
        layout([section(1, 300, 300), section(2, 0, 300)])
      )
    ).toContainEqual(expect.stringContaining('original visual order'))
  })
  it('detects a collapsed tall design even when source has only one section', () => {
    expect(
      renderedFidelityIssues(
        layout([section(1, 0, 4000)]),
        layout([section(1, 0, 800)])
      )
    ).toContainEqual(expect.stringContaining('overall reference proportions'))
  })
  it('detects lost columns, width and large relative-height changes', () => {
    const source = layout([
      section(1, 0, 200),
      section(2, 200, 600, { columns: 3 }),
      section(3, 800, 200)
    ])
    const issues = renderedFidelityIssues(
      source,
      layout([
        section(1, 0, 600),
        section(2, 600, 200, { width: 300 }),
        section(3, 800, 200)
      ])
    )
    expect(issues).toContainEqual(
      expect.stringContaining('Section 2: restore its relative height')
    )
    expect(issues).toContainEqual(
      expect.stringContaining('Section 2: restore its reference content width')
    )
    expect(issues).toContainEqual(
      expect.stringContaining('3-column desktop arrangement')
    )
  })
  it('detects lost live headings, photos and calls to action', () => {
    const item = { x: 20, y: 30, width: 200, height: 40 }
    const source = layout([
      section(1, 0, 500, {
        headings: [item],
        images: [{ ...item, height: 200 }],
        buttons: [item]
      })
    ])
    const issues = renderedFidelityIssues(source, layout([section(1, 0, 500)]))
    expect(issues).toContainEqual(expect.stringContaining('heading hierarchy'))
    expect(issues).toContainEqual(expect.stringContaining('image placements'))
    expect(issues).toContainEqual(
      expect.stringContaining('call-to-action placements')
    )
  })
  it('permits a short logo header to become a wordmark and still requires product photos', () => {
    const source = layout([
      section(1, 0, 120, {
        images: [{ x: 200, y: 20, width: 180, height: 50 }]
      }),
      section(2, 120, 500, {
        images: [{ x: 100, y: 150, width: 400, height: 300 }]
      })
    ])
    const issues = renderedFidelityIssues(
      source,
      layout([section(1, 0, 120), section(2, 120, 500)])
    )
    expect(issues).not.toContainEqual(
      expect.stringContaining('Section 1: restore the reference image')
    )
    expect(issues).toContainEqual(
      expect.stringContaining('Section 2: restore the reference image')
    )
  })
  it('detects displaced images and buttons independently of counts', () => {
    const source = layout([
      section(1, 0, 1000, {
        images: [{ x: 20, y: 40, width: 200, height: 200 }],
        buttons: [{ x: 40, y: 300, width: 160, height: 40 }]
      })
    ])
    const output = layout([
      section(1, 0, 1000, {
        images: [{ x: 380, y: 40, width: 200, height: 200 }],
        buttons: [{ x: 40, y: 850, width: 160, height: 40 }]
      })
    ])
    const issues = renderedFidelityIssues(source, output)
    expect(issues).toContainEqual(
      expect.stringContaining('relative image positions')
    )
    expect(issues).toContainEqual(
      expect.stringContaining('relative button positions')
    )
  })
  it('does not invent live text or photo-count requirements from source art', () => {
    const source = layout([
      section(1, 0, 1000, {
        textLength: 0,
        images: [
          { x: 0, y: 0, width: 600, height: 500 },
          { x: 0, y: 500, width: 600, height: 500 }
        ]
      })
    ])
    const output = layout([
      section(1, 0, 1050, {
        headings: [{ x: 20, y: 10, width: 560, height: 40 }],
        images: [{ x: 100, y: 100, width: 400, height: 300 }],
        buttons: [{ x: 200, y: 800, width: 200, height: 40 }]
      })
    ])
    expect(renderedFidelityIssues(source, output)).toEqual([])
  })
  it('checks phone section order and horizontal overflow', () => {
    const source = layout([section(1, 0, 200), section(2, 200, 200)])
    const mobile = layout(
      [
        section(1, 200, 200, { width: 450 }),
        section(2, 0, 200, { width: 450 })
      ],
      450
    )
    mobile.overflow = true
    const issues = renderedFidelityIssues(source, source, mobile)
    expect(issues).toContainEqual(
      expect.stringContaining('horizontal overflow')
    )
    expect(issues).toContainEqual(expect.stringContaining('stacks on phones'))
  })
  it('explicitly reports unavailable or invalid geometry', () => {
    const source = layout([section(1, 0, 200)])
    expect(renderedFidelityIssues(null, source)).toEqual([
      expect.stringContaining('measurements are unavailable')
    ])
    expect(renderedFidelityIssues(source, { width: 600, height: 200 })).toEqual(
      [expect.stringContaining('measurements are unavailable')]
    )
    expect(
      renderedFidelityIssues(source, layout([section(1, 0, Number.NaN)]))
    ).toEqual([expect.stringContaining('measurements are invalid')])
    expect(
      renderedFidelityIssues(source, source, {
        width: 375,
        height: 200,
        sections: []
      })
    ).toEqual([
      expect.stringContaining('Phone section measurements are unavailable')
    ])
    expect(
      renderedFidelityIssues(
        source,
        layout([
          section(1, 0, 200, {
            images: [{ x: 0, y: Number.NaN, width: 20, height: 20 }]
          })
        ])
      )
    ).toEqual([expect.stringContaining('measurements are invalid')])
  })
})
