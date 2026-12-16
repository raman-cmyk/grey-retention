import sharp from 'sharp'
import { cloneObjectMasksSchema } from './clone-object-segmenter'
import { imageDigest, type CloneBox } from './clone-quality'
export type CloneMeasuredObject = {
  id: string
  label: string
  paintOrder: number
  box: CloneBox
  coverage: number
  centre: { x: number; y: number }
  rotation: number
  maskDigest: string
  edgeMatch: number
  mask: Buffer
}
/** Decode proposed masks, then measure actual mask pixels and independently check their edges in the original crop. */
export async function measureCloneObjectMasks(source: Buffer, raw: unknown) {
  const proposed = cloneObjectMasksSchema.parse(raw),
    { data: rgb, info } = await sharp(source, { limitInputPixels: 8000000 })
      .flatten({ background: '#ffffff' })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true }),
    objects: CloneMeasuredObject[] = [],
    problems = [...proposed.unresolved]
  for (const [index, item] of proposed.objects.entries()) {
    const fail = (reason: string) =>
      problems.push('Object ' + (index + 1) + ': ' + reason)
    const [ny, nx, nb, nr] = item.box_2d,
      left = Math.floor((nx * info.width) / 1000),
      top = Math.floor((ny * info.height) / 1000),
      right = Math.ceil((nr * info.width) / 1000),
      bottom = Math.ceil((nb * info.height) / 1000),
      w = right - left,
      h = bottom - top
    if (
      w < 2 ||
      h < 2 ||
      left < 0 ||
      top < 0 ||
      right > info.width ||
      bottom > info.height
    ) {
      fail('invalid proposed mask extent')
      continue
    }
    let decoded: Buffer
    try {
      const bytes = Array.isArray(item.mask)
        ? await sharp(
            Buffer.from(
              '<svg xmlns="http://www.w3.org/2000/svg" width="' +
                info.width +
                '" height="' +
                info.height +
                '"><rect width="100%" height="100%" fill="black"/><polygon fill="white" points="' +
                item.mask
                  .map(
                    ([x, y]) =>
                      (x * info.width) / 1000 + ',' + (y * info.height) / 1000
                  )
                  .join(' ') +
                '"/></svg>'
            )
          )
            .extract({ left, top, width: w, height: h })
            .png()
            .toBuffer()
        : Buffer.from(
            item.mask.replace(/^data:image\/png;base64,/, ''),
            'base64'
          )
      const image = sharp(bytes, { limitInputPixels: 8000000 }),
        meta = await image.metadata()
      if (meta.format !== 'png' || (meta.pages ?? 1) !== 1) throw Error('bad')
      decoded = await image
        .resize(w, h)
        .flatten({ background: '#000000' })
        .removeAlpha()
        .greyscale()
        .raw()
        .toBuffer()
    } catch {
      fail('segmentation did not return a valid PNG probability mask')
      continue
    }
    const mask = Buffer.alloc(info.width * info.height),
      points: number[] = []
    let minX = info.width,
      minY = info.height,
      maxX = -1,
      maxY = -1,
      sumX = 0,
      sumY = 0
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (decoded[y * w + x] >= 128) {
          const xx = left + x,
            yy = top + y,
            p = yy * info.width + xx
          mask[p] = 255
          points.push(p)
          sumX += xx
          sumY += yy
          minX = Math.min(minX, xx)
          minY = Math.min(minY, yy)
          maxX = Math.max(maxX, xx)
          maxY = Math.max(maxY, yy)
        }
    if (points.length < 32) {
      fail('no measurable subject pixels')
      continue
    }
    let boundary = 0,
      matched = 0
    for (const p of points) {
      const x = p % info.width,
        y = Math.floor(p / info.width)
      if (x === 0 || y === 0 || x === info.width - 1 || y === info.height - 1)
        continue
      if (
        mask[p - 1] &&
        mask[p + 1] &&
        mask[p - info.width] &&
        mask[p + info.width]
      )
        continue
      boundary++
      let found = false
      for (let dy = -4; dy <= 4 && !found; dy++)
        for (let dx = -4; dx <= 4; dx++) {
          const xx = x + dx,
            yy = y + dy
          if (xx < 1 || yy < 1 || xx >= info.width - 1 || yy >= info.height - 1)
            continue
          const q = yy * info.width + xx
          if (
            [q - 1, q + 1, q - info.width, q + info.width].some((n) =>
              [0, 1, 2].some(
                (c) => Math.abs(rgb[q * 3 + c] - rgb[n * 3 + c]) > 12
              )
            )
          ) {
            found = true
            break
          }
        }
      if (found) matched++
    }
    const edgeMatch = boundary ? matched / boundary : 0
    if (edgeMatch < 0.95) {
      fail(
        'fewer than 95% of mask boundaries match actual source edges within 4px'
      )
      continue
    }
    const box = {
        x: minX,
        y: minY,
        width: maxX - minX + 1,
        height: maxY - minY + 1
      },
      cx = sumX / points.length,
      cy = sumY / points.length
    let xx = 0,
      yy = 0,
      xy = 0
    for (const p of points) {
      const x = (p % info.width) - cx,
        y = Math.floor(p / info.width) - cy
      xx += x * x
      yy += y * y
      xy += x * y
    }
    const axis = (Math.atan2(2 * xy, xx - yy) * 90) / Math.PI,
      rotation =
        box.width > box.height * 1.2 ? axis : axis >= 0 ? axis - 90 : axis + 90
    objects.push({
      id: 'object-' + index,
      label: item.label,
      paintOrder: item.paint_order,
      box,
      coverage: points.length / (box.width * box.height),
      centre: { x: cx, y: cy },
      rotation,
      maskDigest: imageDigest(mask),
      edgeMatch,
      mask
    })
  }
  // Visible-instance masks cannot silently claim the same product pixels twice.
  for (let i = 0; i < objects.length; i++)
    for (let j = i + 1; j < objects.length; j++) {
      let overlap = 0,
        a = 0,
        b = 0
      for (let p = 0; p < objects[i].mask.length; p++) {
        if (objects[i].mask[p]) a++
        if (objects[j].mask[p]) b++
        if (objects[i].mask[p] && objects[j].mask[p]) overlap++
      }
      if (overlap / Math.max(1, Math.min(a, b)) > 0.1)
        problems.push(
          'Individual product masks overlap by more than ten percent'
        )
    }
  return { objects, problems, sourceDigest: imageDigest(source) }
}
