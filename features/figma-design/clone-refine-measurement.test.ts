// @vitest-environment node
import { it, expect } from 'vitest'
import sharp from 'sharp'
import { detectCloneSection } from './clone-detection'
import { refineCloneMeasurement } from './clone-refine-measurement'
it('measures one-pixel dividers and adds only pixel-backed missed geometry without changing prior IDs', async () => {
  const png = await sharp(
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="80"><rect width="300" height="80" fill="#e6faff"/><rect x="20" y="40" width="90" height="1" fill="#333333"/><rect x="190" y="40" width="90" height="1" fill="#333333"/></svg>'
    )
  )
    .png()
    .toBuffer()
  const found = await detectCloneSection('s1', png, [])
  expect(found.elements.filter((e) => e.kind_guess === 'line')).toHaveLength(2)
  const old = {
    ...found,
    elements: found.elements.filter((e) => e.kind_guess !== 'line')
  }
  const next = await refineCloneMeasurement({
    png,
    measurement: old,
    revision: 1,
    missed: [{ bbox: { x: 19, y: 40, width: 92, height: 1 } }]
  })
  expect(next.elements.slice(0, old.elements.length)).toEqual(old.elements)
  const line = next.elements.find((e) => e.id === 's1:refine:1-0')!
  expect(line.bbox).toEqual({ x: 20, y: 40, width: 90, height: 1 })
  expect(next.shapes.find((s) => s.id === line.shape_id)?.path).toBeTruthy()
  const again = await refineCloneMeasurement({
    png,
    measurement: next,
    revision: 2,
    missed: [{ bbox: { x: 19, y: 40, width: 92, height: 1 } }]
  })
  expect(again.elements).toEqual(next.elements)
})
it('uses new OCR pixel boxes rather than a model candidate box when refining missing live text', async () => {
  const png = await sharp(
      Buffer.from(
        '<svg width="120" height="80"><rect width="120" height="80" fill="white"/><rect x="12" y="14" width="40" height="15" fill="black"/></svg>'
      )
    )
      .png()
      .toBuffer(),
    old = await detectCloneSection('s1', png, [])
  const next = await refineCloneMeasurement({
    png,
    measurement: old,
    revision: 1,
    missed: [
      { role: 'headline', bbox: { x: 10, y: 10, width: 70, height: 25 } }
    ],
    ocr: async () => [
      {
        id: 'new-ocr',
        text: 'Actual',
        confidence: 0.99,
        box: { x: 10, y: 12, width: 40, height: 15 },
        words: [
          {
            id: 'new-word',
            text: 'Actual',
            confidence: 0.99,
            box: { x: 10, y: 12, width: 40, height: 15 }
          }
        ]
      }
    ]
  })
  const text = next.elements.find((e) =>
    e.words.some((w) => w.id === 'new-word')
  )!
  expect(text.words[0].box).toEqual({ x: 12, y: 14, width: 40, height: 15 })
  expect(text.bbox).not.toEqual({ x: 10, y: 10, width: 70, height: 25 })
})
