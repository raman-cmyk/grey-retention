import sharp from 'sharp'
import { orientedCloneSubject } from './clone-image-placement'
import { imageDigest } from './clone-quality'
export async function cloneAssetMetadata(bytes: Buffer) {
  const image = sharp(bytes, { limitInputPixels: 40000000 }),
    meta = await image.metadata()
  if (!meta.width || !meta.height) throw Error('clone_asset_dimensions_missing')
  const { data, info } = await image
    .resize({
      width: 512,
      height: 512,
      fit: 'inside',
      withoutEnlargement: true
    })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  let left = info.width,
    right = -1,
    top = info.height,
    bottom = -1,
    solid = 0,
    transparent = 0,
    sumX = 0,
    sumY = 0
  for (let y = 0; y < info.height; y++)
    for (let x = 0; x < info.width; x++) {
      const alpha = data[(y * info.width + x) * 4 + 3]
      if (alpha < 10) transparent++
      if (alpha >= 128) {
        solid++
        sumX += x
        sumY += y
        left = Math.min(left, x)
        right = Math.max(right, x)
        top = Math.min(top, y)
        bottom = Math.max(bottom, y)
      }
    }
  const pixels = info.width * info.height,
    mask = new Uint8Array(pixels)
  let xx = 0,
    yy = 0,
    xy = 0
  if (solid)
    for (let y = 0; y < info.height; y++)
      for (let x = 0; x < info.width; x++)
        if (data[(y * info.width + x) * 4 + 3] >= 128) {
          const p = y * info.width + x,
            dx = x - sumX / solid,
            dy = y - sumY / solid
          mask[p] = 1
          xx += dx * dx
          yy += dy * dy
          xy += dx * dy
        }
  const axis = (Math.atan2(2 * xy, xx - yy) * 90) / Math.PI,
    rotation =
      right - left > (bottom - top) * 1.2
        ? axis
        : axis >= 0
          ? axis - 90
          : axis + 90
  const subjectOrientation = solid
    ? orientedCloneSubject(mask, info.width, info.height, rotation)
    : null
  if (subjectOrientation) {
    subjectOrientation.width *= meta.width / info.width
    subjectOrientation.height *= meta.height / info.height
    subjectOrientation.centre.x *= meta.width / info.width
    subjectOrientation.centre.y *= meta.height / info.height
  }
  return {
    sourceDigest: imageDigest(bytes),
    subjectOrientation,
    width: meta.width,
    height: meta.height,
    aspectRatio: meta.width / meta.height,
    hasUsefulTransparency: transparent / pixels >= 0.01,
    transparentShare: transparent / pixels,
    subjectCoverage: solid / pixels,
    subjectCentre: solid
      ? { x: sumX / solid / info.width, y: sumY / solid / info.height }
      : null,
    subjectBox:
      right >= left
        ? {
            x: left / info.width,
            y: top / info.height,
            width: (right - left + 1) / info.width,
            height: (bottom - top + 1) / info.height
          }
        : null,
    edgeClipped:
      right === info.width - 1 ||
      bottom === info.height - 1 ||
      left === 0 ||
      top === 0
  }
}
