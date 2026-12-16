// @vitest-environment node
import { it, expect } from 'vitest'
import sharp from 'sharp'
import { detectCloneSection } from './clone-detection'
import { absorbCloneTextArtifacts } from './clone-text-artifacts'
it('assigns an enclosed glyph counter to its measured text while preserving raw components', async () => {
  const png = await sharp(
    Buffer.from(
      '<svg width="120" height="100"><rect width="120" height="100" fill="#333399"/><rect x="10" y="10" width="80" height="60" fill="white"/><rect x="30" y="25" width="40" height="30" fill="#333399"/></svg>'
    )
  )
    .png()
    .toBuffer()
  const box = { x: 10, y: 10, width: 80, height: 60 },
    measurement = await detectCloneSection('s1', png, [
      {
        id: 'text',
        box,
        text: 'O',
        confidence: 1,
        words: [{ id: 'word', box, text: 'O', confidence: 1 }]
      }
    ])
  const counter = measurement.elements.find(
    (e) => !e.words.length && e.bbox.x === 30 && e.bbox.y === 25
  )!
  expect(counter).toBeTruthy()
  const result = await absorbCloneTextArtifacts(png, measurement)
  expect(result.elements.some((e) => e.id === counter.id)).toBe(false)
  expect(result.elements.find((e) => e.id === 'text')?.member_ids).toContain(
    counter.id
  )
  expect(result.raw_elements).toEqual(measurement.raw_elements)
})
