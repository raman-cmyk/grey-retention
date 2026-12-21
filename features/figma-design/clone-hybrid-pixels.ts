import sharp from 'sharp'
import type { CloneBox } from './clone-quality'
export async function nativeSlicePixels(png: Buffer, box: CloneBox, scale = 2) {
  const metadata = await sharp(png, { limitInputPixels: 32000000 }).metadata()
  if (
    !metadata.width ||
    !metadata.height ||
    box.x < 0 ||
    box.y < 0 ||
    box.x + box.width > metadata.width / scale + 0.01 ||
    box.y + box.height > metadata.height / scale + 0.01
  )
    throw Error('clone_hybrid_slice_outside_render')
  const left = Math.min(metadata.width - 1, Math.round(box.x * scale)),
    top = Math.min(metadata.height - 1, Math.round(box.y * scale)),
    right = Math.min(
      metadata.width,
      Math.max(left + 1, Math.round((box.x + box.width) * scale))
    ),
    bottom = Math.min(
      metadata.height,
      Math.max(top + 1, Math.round((box.y + box.height) * scale))
    )
  if (left < 0 || top < 0 || right <= left || bottom <= top)
    throw Error('clone_hybrid_slice_outside_render')
  return sharp(png)
    .extract({ left, top, width: right - left, height: bottom - top })
    .png()
    .toBuffer()
}
/** Only measured uniform native pixels become HTML bgcolor. Graphic edges remain real 2× slices. */
export async function nativeFlatColour(png: Buffer) {
  const { data, info } = await sharp(png, { limitInputPixels: 32000000 })
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const first = [data[0], data[1], data[2]]
  for (let p = 0; p < data.length; p += info.channels)
    if (first.some((n, i) => Math.abs(data[p + i] - n) > 2)) return null
  return '#' + first.map((n) => n.toString(16).padStart(2, '0')).join('')
}
