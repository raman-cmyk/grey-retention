// @vitest-environment node
import { describe, it, expect } from 'vitest'
import {
  createNativeCloneCode,
  validateNativeSectionPlan,
  type NativeSectionPlan
} from './clone-native-build'
import type { CanonicalCloneElement } from './clone-canonical'
import type { MeasuredReferenceSection } from './clone-measure-reference'
import type { MeasuredMapping } from './clone-plan-schema'
const tenant = '11111111-1111-4111-8111-111111111111',
  job = '22222222-2222-4222-8222-222222222222'
const elements: CanonicalCloneElement[] = [
  {
    id: 'curve',
    memberIds: ['pixel-curve'],
    sectionIndex: 0,
    box: { x: 0, y: 0, width: 600, height: 40 },
    role: 'curve_divider',
    cornerStyle: 'custom_path',
    fill: 'solid',
    paintOrder: 1,
    rotation: 0,
    text: null,
    ocrText: '',
    fontSize: null,
    colours: ['#ffffff'],
    shapeIds: ['path'],
    warnings: []
  }
]
const section = { index: 0, id: 's1' } as MeasuredReferenceSection,
  mapping = {} as MeasuredMapping
const plan = (): NativeSectionPlan => ({
  section_index: 0,
  layers: [
    {
      element_id: 'curve',
      construction: 'MEASURED_PATHS',
      shape_ids: ['path'],
      link: null,
      alt: 'A curved divider'
    }
  ],
  flags: []
})
describe('validated native construction boundary', () => {
  it('requires a real owned matching social platform before creating a vector icon', () => {
    const p = plan(),
      e = { ...elements[0], role: 'icon_social' as const }
    p.layers[0] = {
      ...p.layers[0],
      construction: 'ICON',
      shape_ids: [],
      link: 'https://instagram.com/synthetic'
    }
    const m = {
      icons: [
        {
          section_index: 0,
          element_id: e.id,
          icon: 'instagram',
          url: p.layers[0].link
        }
      ]
    } as MeasuredMapping
    expect(
      validateNativeSectionPlan(p, [e], section, m, [p.layers[0].link!])
    ).toEqual(p)
    m.icons[0].icon = 'facebook'
    expect(() =>
      validateNativeSectionPlan(p, [e], section, m, [p.layers[0].link!])
    ).toThrow('unverified_icon')
  })
  it('refuses omission, fabricated paths, a curve flattened to a box, and foreign links', () => {
    const p = plan()
    expect(
      validateNativeSectionPlan(p, elements, section, mapping, [])
    ).toEqual(p)
    expect(() =>
      validateNativeSectionPlan(
        { ...p, layers: [] },
        elements,
        section,
        mapping,
        []
      )
    ).toThrow('coverage')
    p.layers[0].shape_ids = ['made-up']
    expect(() =>
      validateNativeSectionPlan(p, elements, section, mapping, [])
    ).toThrow('unmeasured_path')
    p.layers[0].shape_ids = []
    p.layers[0].construction = 'RECTANGLE'
    expect(() =>
      validateNativeSectionPlan(p, elements, section, mapping, [])
    ).toThrow('lost_curve')
    p.layers[0].construction = 'FLAG'
    p.layers[0].link = 'https://foreign.test/'
    expect(() =>
      validateNativeSectionPlan(p, elements, section, mapping, [])
    ).toThrow('unowned_link')
  })
  it('requires a reason for a flagged native placeholder', () => {
    const p = plan()
    p.layers[0].construction = 'FLAG'
    expect(() =>
      validateNativeSectionPlan(p, elements, section, mapping, [])
    ).toThrow('unexplained_gap')
    p.flags = [{ element_id: 'curve', reason: 'A source path is unavailable' }]
    expect(
      validateNativeSectionPlan(p, elements, section, mapping, [])
    ).toEqual(p)
  })
  it('denies the wrong brand before any native mutation', async () => {
    const code = createNativeCloneCode({
      tenantId: tenant,
      jobId: job,
      pageId: '1:2',
      name: 'Synthetic',
      sections: [
        { id: 'header', index: 0, box: { x: 0, y: 0, width: 600, height: 100 } }
      ]
    })
    const run = new Function('figma', 'return (async()=>{' + code + '})()')
    await expect(
      run({ root: { getSharedPluginData: () => 'another tenant' } })
    ).rejects.toThrow('wrong_brand_file')
  })
  it('rejects an assembly that changes the measured order or inserts whitespace', () => {
    expect(() =>
      createNativeCloneCode({
        tenantId: tenant,
        jobId: job,
        pageId: '1:2',
        name: 'Synthetic',
        sections: [
          {
            id: 'header',
            index: 0,
            box: { x: 0, y: 0, width: 600, height: 100 }
          },
          { id: 's1', index: 1, box: { x: 0, y: 200, width: 600, height: 100 } }
        ]
      })
    ).toThrow('assembly_order')
  })
})
