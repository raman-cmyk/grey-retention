import sharp from 'sharp'
/** Canny-style source edges: suppress compression noise, retain weak edges only when connected to strong edges. */
export async function cloneRasterEdges(source: Buffer) {
  const { data, info } = await sharp(source, { limitInputPixels: 8000000 })
      .flatten({ background: '#ffffff' })
      .removeAlpha()
      .blur(0.8)
      .raw()
      .toBuffer({ resolveWithObject: true }),
    w = info.width,
    h = info.height,
    magnitude = new Float32Array(w * h),
    direction = new Uint8Array(w * h)
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x
      let best = 0,
        angle = 0
      for (let c = 0; c < 3; c++) {
        const v = (dx: number, dy: number) =>
          data[((y + dy) * w + x + dx) * 3 + c]
        const gx =
            -v(-1, -1) +
            v(1, -1) -
            2 * v(-1, 0) +
            2 * v(1, 0) -
            v(-1, 1) +
            v(1, 1),
          gy =
            -v(-1, -1) -
            2 * v(0, -1) -
            v(1, -1) +
            v(-1, 1) +
            2 * v(0, 1) +
            v(1, 1),
          n = Math.hypot(gx, gy)
        if (n > best) {
          best = n
          angle = ((Math.atan2(gy, gx) * 180) / Math.PI + 180) % 180
        }
      }
      magnitude[p] = best
      direction[p] =
        angle < 22.5 || angle >= 157.5
          ? 0
          : angle < 67.5
            ? 1
            : angle < 112.5
              ? 2
              : 3
    }
  const weak = new Uint8Array(w * h),
    edges = new Uint8Array(w * h),
    queue = new Int32Array(w * h)
  let length = 0
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x,
        n = magnitude[p],
        d = direction[p],
        a = d === 0 ? p - 1 : d === 1 ? p - w - 1 : d === 2 ? p - w : p - w + 1,
        b = d === 0 ? p + 1 : d === 1 ? p + w + 1 : d === 2 ? p + w : p + w - 1
      if (n < 10 || n < magnitude[a] || n < magnitude[b]) continue
      weak[p] = 1
      if (n >= 24) {
        edges[p] = 1
        queue[length++] = p
      }
    }
  for (let head = 0; head < length; head++) {
    const p = queue[head],
      x = p % w,
      y = Math.floor(p / w)
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx,
          yy = y + dy
        if (xx <= 0 || yy <= 0 || xx >= w - 1 || yy >= h - 1) continue
        const q = yy * w + xx
        if (weak[q] && !edges[q]) {
          edges[q] = 1
          queue[length++] = q
        }
      }
  }
  return { width: w, height: h, edges }
}
