// @vitest-environment node
import { it, expect } from 'vitest'
import {
  cloneSubjectGeometry,
  cloneSubjectProblems
} from './clone-subject-geometry'
const asset = {
  width: 100,
  height: 200,
  subjectCoverage: 0.5,
  subjectCentre: { x: 0.5, y: 0.5 },
  subjectBox: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 }
}
it('accounts for transparent padding, containment and fill clipping instead of equating image bounds with subject coverage', () => {
  const fit = cloneSubjectGeometry({
    slot: { width: 200, height: 200 },
    fit: 'FIT',
    asset
  })
  expect(fit).toEqual({
    coverage: 0.25,
    centre: { x: 0.5, y: 0.5 },
    edgeClipped: false
  })
  expect(
    cloneSubjectProblems(
      { coverage: 0.25, centre: { x: 0.5, y: 0.5 }, edgeClipped: false },
      fit
    )
  ).toEqual([])
  const fill = cloneSubjectGeometry({
    slot: { width: 200, height: 200 },
    fit: 'FILL',
    asset
  })
  expect(fill.edgeClipped).toBe(true)
  expect(
    cloneSubjectProblems(
      { coverage: 0.25, centre: { x: 0.5, y: 0.5 }, edgeClipped: false },
      fill
    )
  ).toHaveLength(3)
  expect(
    cloneSubjectProblems(
      { coverage: null, centre: null, edgeClipped: false },
      fit
    )
  ).toHaveLength(2)
})
