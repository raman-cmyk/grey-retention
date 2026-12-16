// @vitest-environment node
import { it, expect } from 'vitest'
import sharp from 'sharp'
import {
  measureCloneObjectMasks,
  cloneObjectCompleteness
} from './clone-object-masks'
it('derives subject geometry from decoded masks and rejects mask edges that do not exist in source pixels', async () => {
  const source = await sharp(
      Buffer.from(
        '<svg width="150" height="100"><rect width="150" height="100" fill="#5555bb"/><rect x="20" y="10" width="30" height="70" fill="#ffffff"/></svg>'
      )
    )
      .png()
      .toBuffer(),
    mask = (
      await sharp({
        create: { width: 30, height: 70, channels: 3, background: 'white' }
      })
        .png()
        .toBuffer()
    ).toString('base64')
  const raw = {
    objects: [
      {
        label: 'A package',
        box_2d: [100, (20 / 150) * 1000, 800, (50 / 150) * 1000],
        mask
      }
    ],
    unresolved: []
  }
  const result = await measureCloneObjectMasks(source, raw)
  expect(result.problems).toEqual([])
  expect(result.objects[0]).toMatchObject({
    box: { x: 20, y: 10, width: 30, height: 70 },
    coverage: 1,
    edgeMatch: 1
  })
  expect(
    cloneObjectCompleteness(
      { ...raw, objects: raw.objects.map((o) => ({ ...o, paint_order: 0 })) },
      [{ id: 'object-0', box: { x: 20, y: 40, width: 30, height: 40 } }],
      150,
      100
    )
  ).toContain('Object 1: incomplete package extent')
  const polygon = {
    objects: [
      {
        ...raw.objects[0],
        mask: [
          [(20 / 150) * 1000, 100],
          [(50 / 150) * 1000, 100],
          [(50 / 150) * 1000, 800],
          [(20 / 150) * 1000, 800]
        ]
      }
    ],
    unresolved: []
  }
  expect(
    (await measureCloneObjectMasks(source, polygon)).objects[0]
  ).toMatchObject({
    box: { x: 20, y: 10, width: 30, height: 70 },
    edgeMatch: 1
  })
  const badPolygon = {
    ...polygon,
    objects: [
      {
        ...polygon.objects[0],
        mask: [
          [(30 / 150) * 1000, 100],
          [(60 / 150) * 1000, 100],
          [(60 / 150) * 1000, 800],
          [(30 / 150) * 1000, 800]
        ]
      }
    ]
  }
  expect(
    (await measureCloneObjectMasks(source, badPolygon)).problems.length
  ).toBeGreaterThan(0)
  raw.objects[0].box_2d = [100, (30 / 150) * 1000, 800, (60 / 150) * 1000]
  expect((await measureCloneObjectMasks(source, raw)).problems).not.toEqual([])
  raw.objects[0].mask =
    'data:image/png;base64,' + Buffer.from('not a PNG').toString('base64')
  expect(
    (await measureCloneObjectMasks(source, raw)).problems.join(' ')
  ).toContain('valid PNG')
})
