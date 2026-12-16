// @vitest-environment node
import { describe, it, expect } from 'vitest'
import {
  nativeEmailCode,
  emailDesignSchema,
  verifyNativeEvidence
} from './document'
const design = {
  id: '11111111-1111-4111-8111-111111111111',
  brand: 'Fixture',
  eyebrow: 'An editorial',
  headline: 'A quieter day',
  intro: 'A synthetic email proof.',
  cta: 'Explore',
  storyHeading: 'Less, but better.',
  storyBody: 'One clear idea.',
  closing: 'Make a little room.',
  paper: '#f5f0e6',
  ink: '#243c32',
  accent: '#9e4c2f'
}
describe('native Figma email compiler', () => {
  it('creates editable text and two responsive compositions without a flattened email image', () => {
    const code = nativeEmailCode(design)
    expect(code).toContain('for(const width of [600,375])')
    expect(code).toContain('figma.createText()')
    expect(code).toContain("n.layoutMode='VERTICAL'")
    expect(code).not.toContain('createImage(')
    expect(code).not.toContain('fetch(')
  })
  it('serializes malicious copy as data, rather than executable code', () => {
    const attack = '${globalThis.stolen()} `; figma.root.remove(); //'
    expect(nativeEmailCode({ ...design, headline: attack })).toContain(
      JSON.stringify(attack)
    )
    expect(nativeEmailCode({ ...design, headline: attack })).toMatch(
      /^const d=/
    )
  })
  it('refuses unbounded copy, unexpected fields and invalid palette values', () => {
    for (const patch of [
      { headline: 'x'.repeat(71) },
      { paper: 'red' },
      { arbitraryScript: 'evil()' }
    ])
      expect(emailDesignSchema.safeParse({ ...design, ...patch }).success).toBe(
        false
      )
  })
  it('requires editable layer evidence from both desktop and phone frames', () => {
    const evidence = {
      proofId: design.id,
      createdNodeIds: Array.from({ length: 25 }, (_, i) => '1:' + i),
      frames: [
        {
          width: 600,
          frameId: '1:2',
          photoId: '1:3',
          height: 1700,
          textCount: 14
        },
        {
          width: 375,
          frameId: '1:4',
          photoId: '1:5',
          height: 1600,
          textCount: 14
        }
      ]
    }
    expect(verifyNativeEvidence(design, evidence).frames).toHaveLength(2)
    expect(() =>
      verifyNativeEvidence(design, { ...evidence, proofId: 'wrong' })
    ).toThrow('proof_mismatch')
    expect(() =>
      verifyNativeEvidence(design, {
        ...evidence,
        frames: [{ ...evidence.frames[0], textCount: 0 }, evidence.frames[1]]
      })
    ).toThrow()
  })
})
