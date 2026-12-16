import sharp from 'sharp'
import { z } from 'zod'
import { cloneBoxSchema, cloneLimits, imageDigest } from './clone-quality'

const placementSchema = z.strictObject({
  productId: z.string().min(1).max(120),
  box: cloneBoxSchema,
  rotation: z.number().min(-180).max(180),
  z: z.int().min(0).max(100)
})
/** Only the backdrop may be generated. Products are immutable real pixels pasted afterwards. */
export async function composeProductScene(input: {
  width: number
  height: number
  backdrop: Buffer
  products: { placement: z.infer<typeof placementSchema>; cutout: Buffer }[]
}) {
  const width = z.int().positive().max(2000).parse(input.width),
    height = z.int().positive().max(4000).parse(input.height)
  const canvasWidth = width * 2,
    canvasHeight = height * 2
  if (!input.products.length || input.products.length > 30)
    throw Error('clone_scene_product_count')
  const layers = []
  for (const p of [...input.products].sort(
    (a, b) => a.placement.z - b.placement.z
  )) {
    const placement = placementSchema.parse(p.placement)
    if (p.cutout.length > 8000000) throw Error('clone_product_image_byte_limit')
    const image = sharp(p.cutout, { limitInputPixels: 16000000 })
    const meta = await image.metadata()
    if (!meta.hasAlpha || !['png', 'webp'].includes(meta.format ?? ''))
      throw Error('clone_scene_requires_real_cutout')
    const pixels = await image.ensureAlpha().raw().toBuffer()
    let transparent = false
    for (let at = 3; at < pixels.length; at += 4)
      if (pixels[at] < 10) {
        transparent = true
        break
      }
    if (!transparent) throw Error('clone_cutout_is_opaque_packshot')
    const png = await sharp(p.cutout, { limitInputPixels: 16000000 })
      .resize({
        width: Math.round(placement.box.width * 2),
        height: Math.round(placement.box.height * 2),
        fit: 'contain',
        background: '#00000000'
      })
      .rotate(placement.rotation, { background: '#00000000' })
      .png()
      .toBuffer()
    const actual = await sharp(png).metadata()
    const left = Math.round(
      (placement.box.x + placement.box.width / 2) * 2 - actual.width! / 2
    )
    const top = Math.round(
      (placement.box.y + placement.box.height / 2) * 2 - actual.height! / 2
    )
    if (
      left < 0 ||
      top < 0 ||
      left + actual.width! > canvasWidth ||
      top + actual.height! > canvasHeight
    )
      throw Error('clone_scene_product_outside_slot')
    layers.push({
      placement,
      png,
      left,
      top,
      width: actual.width!,
      height: actual.height!,
      sourceDigest: imageDigest(p.cutout)
    })
  }
  const backdrop = await sharp(input.backdrop, { limitInputPixels: 16000000 })
    .resize(canvasWidth, canvasHeight, { fit: 'cover' })
    .removeAlpha()
    .png()
    .toBuffer()
  const png = await sharp(backdrop)
    .composite(layers.map((l) => ({ input: l.png, left: l.left, top: l.top })))
    .png()
    .toBuffer()
  const final = await sharp(png).ensureAlpha().raw().toBuffer()
  const coverage = new Uint8Array(canvasWidth * canvasHeight)
  const integrity = []
  // Later products may occlude earlier products; verify only their actually visible opaque pixels.
  for (const layer of [...layers].reverse()) {
    const source = await sharp(layer.png).ensureAlpha().raw().toBuffer()
    let visible = 0,
      opaque = 0,
      sumA = 0,
      sumB = 0,
      sumAA = 0,
      sumBB = 0,
      sumAB = 0
    for (let y = 0; y < layer.height; y++)
      for (let x = 0; x < layer.width; x++) {
        const at = (y * layer.width + x) * 4
        if (source[at + 3] < 250) continue
        opaque++
        const pixel = (y + layer.top) * canvasWidth + x + layer.left
        if (coverage[pixel]) continue
        visible++
        coverage[pixel] = 1
        const a =
          source[at] * 0.2126 +
          source[at + 1] * 0.7152 +
          source[at + 2] * 0.0722
        const b =
          final[pixel * 4] * 0.2126 +
          final[pixel * 4 + 1] * 0.7152 +
          final[pixel * 4 + 2] * 0.0722
        sumA += a
        sumB += b
        sumAA += a * a
        sumBB += b * b
        sumAB += a * b
      }
    // Masked SSIM over visible opaque product pixels, independently decoded from the final PNG.
    const ma = sumA / Math.max(1, visible),
      mb = sumB / Math.max(1, visible),
      divisor = Math.max(1, visible - 1)
    const va = Math.max(0, (sumAA - visible * ma * ma) / divisor),
      vb = Math.max(0, (sumBB - visible * mb * mb) / divisor),
      cov = (sumAB - visible * ma * mb) / divisor
    const c1 = (0.01 * 255) ** 2,
      c2 = (0.03 * 255) ** 2
    const score = visible
      ? Math.min(
          1,
          Math.max(
            -1,
            ((2 * ma * mb + c1) * (2 * cov + c2)) /
              ((ma * ma + mb * mb + c1) * (va + vb + c2))
          )
        )
      : 0
    if (
      visible < 32 ||
      visible / Math.max(1, opaque) < 0.65 ||
      score < cloneLimits.productIntegrity
    )
      throw Error('clone_product_integrity_failed')
    integrity.push({
      productId: layer.placement.productId,
      score,
      visiblePixels: visible,
      sourceDigest: layer.sourceDigest
    })
  }
  const grouped = new Map<
    string,
    {
      productId: string
      score: number
      visiblePixels: number
      sourceDigests: string[]
    }
  >()
  for (const check of integrity) {
    const prior = grouped.get(check.productId)
    grouped.set(check.productId, {
      productId: check.productId,
      score: Math.min(prior?.score ?? 1, check.score),
      visiblePixels: (prior?.visiblePixels ?? 0) + check.visiblePixels,
      sourceDigests: [
        ...new Set([...(prior?.sourceDigests ?? []), check.sourceDigest])
      ]
    })
  }
  return {
    png,
    backdrop,
    layers,
    integrity: [...grouped.values()],
    digest: imageDigest(png)
  }
}
