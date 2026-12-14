import { describe, expect, it } from 'vitest'
import {
  replicaRepairNeedsVisuals,
  targetedRepairOrdinals
} from './section-fidelity'
import { designInspectorAgent, inspectionIssues } from './inspector'

describe('design inspector', () => {
  it('turns problems into section findings the correction can target, with the reference screenshot', () => {
    const issues = inspectionIssues({
      verdict: 'fix',
      problems: [
        {
          section: 2,
          area: 'cut_off_text',
          problem: 'The jar labels are cut off by the circle.',
          fix: 'Use the cut-out in the circle.'
        }
      ]
    })
    expect(issues).toEqual([
      'Section 2: Design inspector, rendered phone version (cut off text): The jar labels are cut off by the circle. Fix: Use the cut-out in the circle.'
    ])
    expect(replicaRepairNeedsVisuals(issues)).toBe(true)
    expect(
      targetedRepairOrdinals(issues, {
        subject: 's',
        preview: 'p',
        limitations: [],
        sections: [
          { ordinal: 1, purpose: 'Header', html: '<p>a</p>' },
          { ordinal: 2, purpose: 'Hero', html: '<p>b</p>' }
        ]
      })
    ).toEqual([2])
  })

  it('passes with nothing to fix, and sends only the phone slices', () => {
    expect(inspectionIssues({ verdict: 'pass', problems: [] })).toEqual([])
    const tiles = [{ mediaType: 'image/jpeg' as const, base64: 'aW1hZ2U=' }]
    expect(
      designInspectorAgent.images!({
        tiles,
        slices: [],
        sections: [],
        photos: [],
        brand: 'b'
      })
    ).toEqual(tiles)
  })
})
