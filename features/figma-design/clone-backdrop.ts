import sharp from 'sharp'
/** Exact most frequent source RGB, with no model estimate or palette rounding. */
export async function measuredCloneBackdrop(png: Buffer) {
  const { data, info } = await sharp(png, { limitInputPixels: 8000000 })
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const counts = new Map<number, number>()
  for (let p = 0; p < data.length; p += info.channels) {
    const rgb = (data[p] << 16) | (data[p + 1] << 8) | data[p + 2]
    counts.set(rgb, (counts.get(rgb) ?? 0) + 1)
  }
  const top = [...counts].sort((a, b) => b[1] - a[1])[0]
  if (!top) throw Error('clone_backdrop_pixels_missing')
  return '#' + top[0].toString(16).padStart(6, '0')
}
