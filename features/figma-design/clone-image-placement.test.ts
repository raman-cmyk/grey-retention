// @vitest-environment node
import { it, expect } from 'vitest'
import sharp from 'sharp'
import {
  orientedCloneSubject,
  placeCloneImage,
  placedCloneAlphaBox
} from './clone-image-placement'
import { cloneAssetMetadata } from './clone-asset-metadata'
it('uses occupied pixel-square bounds and preserves transparent asset padding under rotation', async () => {
  const png = await sharp(
      Buffer.from(
        '<svg width="100" height="200"><rect x="30" y="20" width="40" height="160" fill="red"/></svg>'
      )
    )
      .png()
      .toBuffer(),
    asset = await cloneAssetMetadata(png),
    reference = {
      centre: { x: 200, y: 300 },
      width: 20,
      height: 80,
      rotation: 15
    },
    p = placeCloneImage(reference, asset),
    s = asset.subjectOrientation!,
    a = (p.rotation * Math.PI) / 180,
    scale = p.width / asset.width
  expect(p.width / p.height).toBeCloseTo(0.5)
  expect(p.width).toBeCloseTo(50)
  expect(
    p.x + (s.centre.x * Math.cos(a) - s.centre.y * Math.sin(a)) * scale
  ).toBeCloseTo(200)
  expect(
    p.y + (s.centre.x * Math.sin(a) + s.centre.y * Math.cos(a)) * scale
  ).toBeCloseTo(300)
  const mask = new Uint8Array(100)
  for (let y = 2; y < 8; y++) for (let x = 3; x < 7; x++) mask[y * 10 + x] = 1
  expect(orientedCloneSubject(mask, 10, 10, 0)).toEqual({
    centre: { x: 5, y: 5 },
    width: 4,
    height: 6,
    rotation: 0
  })
  expect(() => orientedCloneSubject(new Uint8Array(1), 10, 10, 0)).toThrow(
    'size'
  )
})
it('does not apply an existing asset tilt twice', () => {
  const asset = {
    width: 100,
    height: 200,
    subjectOrientation: {
      centre: { x: 50, y: 100 },
      width: 40,
      height: 160,
      rotation: -10
    }
  }
  expect(
    placeCloneImage(
      { centre: { x: 200, y: 300 }, width: 40, height: 160, rotation: -10 },
      asset
    ).rotation
  ).toBe(0)
})
it('preserves visual weight when a squat product replaces a tall one without stretching its pixels', () => {
  const asset = {
      width: 100,
      height: 100,
      subjectCoverage: 0.25,
      subjectOrientation: {
        centre: { x: 50, y: 50 },
        width: 50,
        height: 50,
        rotation: 0
      }
    },
    p = placeCloneImage(
      { centre: { x: 200, y: 300 }, width: 40, height: 160, rotation: 0 },
      asset,
      6400
    )
  expect(p.width).toBeCloseTo(160)
  expect(p.height).toBeCloseTo(160)
  expect(asset.subjectCoverage * p.width * p.height).toBeCloseTo(6400)
  expect(p.x + p.width / 2).toBeCloseTo(200)
  expect(p.y + p.height / 2).toBeCloseTo(300)
})

it('masks only inspected visible alpha, projected through actual native rotation and clipped to its section', () => {
  const asset = { subjectBox: { x: 0.25, y: 0.1, width: 0.5, height: 0.8 } },
    p = { x: 50, y: 60, width: 100, height: 200, rotation: 0 }
  expect(placedCloneAlphaBox(asset, p, { width: 600, height: 300 })).toEqual({
    x: 75,
    y: 80,
    width: 50,
    height: 160
  })
  expect(
    placedCloneAlphaBox(
      asset,
      { ...p, rotation: 90 },
      { width: 600, height: 300 }
    )
  ).toMatchObject({ x: 0, y: 85, height: 50 })
  expect(placedCloneAlphaBox({}, p, { width: 600, height: 300 })).toBeNull()
})
