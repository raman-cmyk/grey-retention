import sharp from 'sharp'
/** Required source paths are rasterized independently; a nearby edge must actually exist in the saved native pixels. */
export async function clonePathEdgeDistance(input: {
  render: Buffer
  width: number
  height: number
  paths: string[]
}) {
  if (!input.paths.length) return null
  if (
    input.paths.length > 100 ||
    input.width * input.height > 8000000 ||
    input.paths.some(
      (p) => p.length > 32000 || !/^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\s-]+$/.test(p)
    )
  )
    throw Error('clone_edge_path_limit')
  const expected = await sharp(
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="' +
        input.width +
        '" height="' +
        input.height +
        '"><rect width="100%" height="100%" fill="white"/>' +
        input.paths.map((p) => '<path d="' + p + '" fill="black"/>').join('') +
        '</svg>'
    )
  )
    .removeAlpha()
    .raw()
    .toBuffer()
  const { data, info } = await sharp(input.render, {
    limitInputPixels: 8000000
  })
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  if (info.width !== input.width || info.height !== input.height)
    throw Error('clone_edge_render_geometry')
  const w = info.width,
    h = info.height,
    edge = new Uint8Array(w * h),
    points: number[] = []
  const contrast = (bytes: Buffer, p: number, q: number) =>
    Math.max(
      ...[0, 1, 2].map((c) => Math.abs(bytes[p * 3 + c] - bytes[q * 3 + c]))
    )
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x
      if (contrast(data, p, p - 1) > 12 || contrast(data, p, p - w) > 12)
        edge[p] = 1
      if (
        contrast(expected, p, p - 1) > 100 ||
        contrast(expected, p, p - w) > 100
      )
        points.push(p)
    }
  if (!points.length) return null
  const distance = new Float32Array(w * h).fill(65),
    diagonal = Math.SQRT2
  for (let p = 0; p < edge.length; p++) if (edge[p]) distance[p] = 0
  // Bounded two-pass chamfer distance is an upper bound on Euclidean distance; it cannot manufacture a pass.
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = y * w + x
      distance[p] = Math.min(
        distance[p],
        x ? distance[p - 1] + 1 : 65,
        y ? distance[p - w] + 1 : 65,
        x && y ? distance[p - w - 1] + diagonal : 65,
        x + 1 < w && y ? distance[p - w + 1] + diagonal : 65
      )
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const p = y * w + x
      distance[p] = Math.min(
        distance[p],
        x + 1 < w ? distance[p + 1] + 1 : 65,
        y + 1 < h ? distance[p + w] + 1 : 65,
        x + 1 < w && y + 1 < h ? distance[p + w + 1] + diagonal : 65,
        x && y + 1 < h ? distance[p + w - 1] + diagonal : 65
      )
    }
  let maximum = 0
  for (const p of points) maximum = Math.max(maximum, distance[p])
  return maximum
}
