import sharp from 'sharp'
/** Low-frequency DCT hash of actual image pixels, including the visible product rather than a remote URL. */
export async function clonePerceptualHash(bytes: Buffer) {
  const image = sharp(bytes, { limitInputPixels: 40000000 }),
    meta = await image.metadata(),
    rgba = await image.ensureAlpha().raw().toBuffer()
  let left = meta.width!,
    right = -1,
    top = meta.height!,
    bottom = -1
  for (let y = 0; y < meta.height!; y++)
    for (let x = 0; x < meta.width!; x++)
      if (rgba[(y * meta.width! + x) * 4 + 3] >= 128) {
        left = Math.min(left, x)
        right = Math.max(right, x)
        top = Math.min(top, y)
        bottom = Math.max(bottom, y)
      }
  if (right < left) throw Error('clone_hash_empty_image')
  const data = await sharp(bytes)
      .extract({ left, top, width: right - left + 1, height: bottom - top + 1 })
      .flatten({ background: '#eeeeee' })
      .resize(32, 32, { fit: 'contain', background: '#eeeeee' })
      .greyscale()
      .raw()
      .toBuffer(),
    values = []
  for (let u = 0; u < 8; u++)
    for (let v = 0; v < 8; v++) {
      if (!u && !v) continue
      let sum = 0
      for (let y = 0; y < 32; y++)
        for (let x = 0; x < 32; x++)
          sum +=
            data[y * 32 + x] *
            Math.cos(((2 * x + 1) * u * Math.PI) / 64) *
            Math.cos(((2 * y + 1) * v * Math.PI) / 64)
      values.push(sum)
    }
  const median = [...values].sort((a, b) => a - b)[
    Math.floor(values.length / 2)
  ]
  let bits = 0n
  for (const value of values) bits = (bits << 1n) | (value >= median ? 1n : 0n)
  return bits.toString(16).padStart(16, '0')
}
export function clonePerceptualSimilarity(a: string, b: string) {
  if (!/^[a-f0-9]{16}$/.test(a) || !/^[a-f0-9]{16}$/.test(b))
    throw Error('clone_hash_invalid')
  let n = BigInt('0x' + a) ^ BigInt('0x' + b),
    distance = 0
  while (n) {
    distance += Number(n & 1n)
    n >>= 1n
  }
  return 1 - distance / 63
}
