/**
 * PHOTO-TAG-001: a JPEG's, PNG's or WebP's width and height from its first
 * bytes, without decoding it; null when they cannot be read. The designer
 * uses them to keep a photo at its own shape.
 */
export function imageSize(
  bytes: Uint8Array
): { width: number; height: number } | null {
  const b = bytes
  const ok = (w: number, h: number) =>
    w > 0 && h > 0 && w <= 20000 && h <= 20000 ? { width: w, height: h } : null
  // PNG: IHDR right after the signature.
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
    return ok(v.getUint32(16), v.getUint32(20))
  }
  // JPEG: the first start-of-frame marker.
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) {
        i++
        continue
      }
      const marker = b[i + 1]!
      if (
        marker === 0xd8 ||
        marker === 0x01 ||
        (marker >= 0xd0 && marker <= 0xd7)
      ) {
        i += 2
        continue
      }
      const length = (b[i + 2]! << 8) | b[i + 3]!
      if (
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc
      )
        return ok((b[i + 7]! << 8) | b[i + 8]!, (b[i + 5]! << 8) | b[i + 6]!)
      if (length < 2) return null
      i += 2 + length
    }
    return null
  }
  // WebP: RIFF....WEBP then VP8 / VP8L / VP8X.
  if (
    b.length >= 30 &&
    b[0] === 0x52 &&
    b[8] === 0x57 &&
    b[9] === 0x45 &&
    b[10] === 0x42 &&
    b[11] === 0x50
  ) {
    const chunk = String.fromCharCode(b[12]!, b[13]!, b[14]!, b[15]!)
    if (chunk === 'VP8 ')
      return ok(
        ((b[27]! << 8) | b[26]!) & 0x3fff,
        ((b[29]! << 8) | b[28]!) & 0x3fff
      )
    if (chunk === 'VP8L') {
      const bits = b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24)
      return ok((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1)
    }
    if (chunk === 'VP8X')
      return ok(
        1 + (b[24]! | (b[25]! << 8) | (b[26]! << 16)),
        1 + (b[27]! | (b[28]! << 8) | (b[29]! << 16))
      )
  }
  return null
}
