// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { ReplicaOutput } from './contracts'
import { referenceSectionBlueprint } from './section-blueprint'
import {
  mergeReplicaRepair,
  replicaRepairNeedsVisuals,
  sectionFidelityIssues,
  targetedRepairOrdinals
} from './section-fidelity'

const candidate: ReplicaOutput = {
  subject: 'One clear message',
  preview: 'A matching preview',
  limitations: [],
  sections: [
    { ordinal: 1, purpose: 'Header', html: '<h1>Own brand</h1>' },
    {
      ordinal: 2,
      purpose: 'Products',
      html: '<table><tr><td><img src="https://brand.example/a.jpg" alt="A"></td><td><img src="https://brand.example/b.jpg" alt="B"></td></tr></table>'
    },
    { ordinal: 3, purpose: 'Signoff', html: '<p>See you soon</p>' }
  ]
}

describe('deterministic section fidelity and bounded correction', () => {
  it('allows source legal copy to become a short signoff because the compiler supplies the actual footer', () => {
    const html = '<p>Unsubscribe ' + 'Source address words '.repeat(20) + '</p>'
    const source = {
      sections: [
        { ordinal: 3, html, blueprint: referenceSectionBlueprint(html) }
      ]
    }
    expect(sectionFidelityIssues(candidate, source)).toEqual([])
  })
  it('retains pictures for geometry fixes and omits them from link, palette and copy corrections', () => {
    for (const issue of [
      'Section 2: preserve the 2-column desktop arrangement.',
      'Section 2: restore its relative height and whitespace within the email.',
      'Restore the overall reference proportions; the rendered email is substantially shorter or longer.'
    ])
      expect(replicaRepairNeedsVisuals([issue])).toBe(true)
    for (const issue of [
      'Section 2: Link this catalog image to the matching product URL.',
      'Section 2: Every visible button must have a real destination.',
      'Use the current saved gold brand palette.',
      'Shorten the subject line.',
      'Reduce redundant markup and styling to fit the complete draft.'
    ])
      expect(replicaRepairNeedsVisuals([issue])).toBe(false)
  })
  it('catches a two-column product row flattened into a vertical generic list', () => {
    const source = {
      sections: [
        {
          ordinal: 2,
          html: '',
          blueprint: referenceSectionBlueprint(candidate.sections[1]!.html)
        }
      ]
    }
    const flattened = {
      ...candidate,
      sections: candidate.sections.map((s) =>
        s.ordinal === 2
          ? {
              ...s,
              html: '<img src="https://brand.example/a.jpg" alt="A"><p>Product A</p><img src="https://brand.example/b.jpg" alt="B">'
            }
          : s
      )
    }
    expect(sectionFidelityIssues(flattened, source)).toEqual([
      expect.stringMatching(/^Section 2: Preserve the reference multi-column/)
    ])
    expect(sectionFidelityIssues(candidate, source)).toEqual([])
  })
  it('does not mistake a single sliced offer image for a mandatory catalog grid', () => {
    const source = {
      sections: [
        {
          ordinal: 1,
          html: '',
          blueprint: referenceSectionBlueprint(
            '<img src="https://reference.example/offer.jpg" width="600" height="100">'
          )
        }
      ]
    }
    expect(sectionFidelityIssues(candidate, source)).toEqual([])
  })
  it('catches a substantial editorial section reduced to a generic sentence', () => {
    const source = {
      sections: [
        {
          ordinal: 3,
          html: '',
          blueprint: referenceSectionBlueprint(
            '<p>' + 'Original editorial words '.repeat(20) + '</p>'
          )
        }
      ]
    }
    expect(sectionFidelityIssues(candidate, source)).toEqual([
      expect.stringMatching(/^Section 3: Restore the reference text density/)
    ])
  })
  it('merges only named corrected sections and prevents changes to approved surrounding work', () => {
    const corrected = {
      ...candidate,
      subject: 'Unexpected subject',
      preview: 'Unexpected preview',
      sections: candidate.sections.map((s) => ({
        ...s,
        html: 'Changed ' + s.ordinal
      }))
    }
    const result = mergeReplicaRepair(candidate, corrected, [
      'Section 2: Fix its product destination.'
    ])
    expect(result?.subject).toBe(candidate.subject)
    expect(result?.preview).toBe(candidate.preview)
    expect(result?.sections[0]).toBe(candidate.sections[0])
    expect(result?.sections[2]).toBe(candidate.sections[2])
    expect(result?.sections[1]?.html).toBe('Changed 2')
  })
  it('accepts only the failing section to save correction output and retains the whole email', () => {
    const corrected = {
      ...candidate,
      sections: [
        { ordinal: 2, purpose: 'Corrected products', html: '<p>Corrected</p>' }
      ]
    }
    expect(
      mergeReplicaRepair(candidate, corrected, ['Section 2: Fix the layout.'])
        ?.sections
    ).toEqual([
      candidate.sections[0],
      corrected.sections[0],
      candidate.sections[2]
    ])
  })
  it('rejects missing, duplicate and unknown correction sections', () => {
    const issue = ['Section 2: Fix the product URL.']
    expect(
      mergeReplicaRepair(
        candidate,
        { ...candidate, sections: [candidate.sections[0]!] },
        issue
      )
    ).toBeNull()
    expect(
      mergeReplicaRepair(
        candidate,
        {
          ...candidate,
          sections: [candidate.sections[1]!, candidate.sections[1]!]
        },
        issue
      )
    ).toBeNull()
    expect(
      mergeReplicaRepair(
        candidate,
        {
          ...candidate,
          sections: [
            ...candidate.sections,
            { ordinal: 9, purpose: 'Unknown', html: '<p>Unknown</p>' }
          ]
        },
        issue
      )
    ).toBeNull()
  })
  it('uses complete correction for global, malformed or unknown-section findings', () => {
    for (const issues of [
      ['Fix the subject.'],
      ['Section 2: Fix its URL.', 'The code is expired.'],
      ['Section 99: Unknown section.'],
      ['Section 2:']
    ]) {
      expect(targetedRepairOrdinals(issues, candidate)).toEqual([])
      expect(mergeReplicaRepair(candidate, candidate, issues)).toBe(candidate)
    }
  })
})
