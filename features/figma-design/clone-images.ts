import sharp from 'sharp'
import {
  blueprintSchema,
  type Blueprint
} from '@/features/email/design-engine/blueprint'
import { cloneBoxSchema, imageDigest, type CloneBox } from './clone-quality'

export type SectionCrop = {
  sectionId: string
  box: CloneBox
  png: Buffer
  digest: string
}
export function referenceRegions(raw: Blueprint) {
  const bp = blueprintSchema.parse(raw)
  const regions: { sectionId: string; box: CloneBox }[] = []
  let y = 0
  const add = (sectionId: string, height: number) => {
    if (height < 0) throw Error('clone_negative_region')
    if (height)
      regions.push({ sectionId, box: { x: 0, y, width: bp.width, height } })
    y += height
  }
  add('header', bp.margin.top)
  for (const s of bp.sections) add('s' + s.ordinal, s.gapBefore + s.height)
  add('footer', bp.margin.bottom + bp.bottom)
  return { width: bp.width, height: y, regions }
}
/** Reject inconsistent capture/blueprint pairs before reserving any AI spend. */
export async function assertReferenceScreenshot(bytes: Buffer, raw: Blueprint) {
  const plan = referenceRegions(raw)
  if (!bytes.length || bytes.length > 16000000)
    throw Error('clone_image_byte_limit')
  const metadata = await sharp(bytes, { limitInputPixels: 32000000 }).metadata()
  if (
    !['jpeg', 'png', 'webp'].includes(metadata.format ?? '') ||
    !metadata.width ||
    !metadata.height ||
    (metadata.pages ?? 1) > 1
  )
    throw Error('clone_image_format')
  if (metadata.width < plan.width * 0.75)
    throw Error('clone_image_resolution_too_low')
  const height = (metadata.height * plan.width) / metadata.width
  if (Math.abs(height - plan.height) > 2)
    throw Error('clone_reference_height_mismatch')
}
async function checkedImage(bytes: Buffer, width: number) {
  if (!bytes.length || bytes.length > 16000000)
    throw Error('clone_image_byte_limit')
  const image = sharp(bytes, { limitInputPixels: 32000000, animated: false })
  const meta = await image.metadata()
  if (
    !['jpeg', 'png', 'webp'].includes(meta.format ?? '') ||
    !meta.width ||
    !meta.height ||
    (meta.pages ?? 1) > 1
  )
    throw Error('clone_image_format')
  if (meta.width < width * 0.75) throw Error('clone_image_resolution_too_low')
  // Preserve aspect ratio. Never stretch a short render to fit a tall source.
  return image
    .resize({ width })
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .png()
    .toBuffer()
}
export async function sliceReference(
  bytes: Buffer,
  raw: Blueprint
): Promise<SectionCrop[]> {
  const plan = referenceRegions(raw)
  const png = await checkedImage(bytes, plan.width)
  const meta = await sharp(png).metadata()
  if (Math.abs(meta.height! - plan.height) > 2)
    throw Error('clone_reference_height_mismatch')
  const output: SectionCrop[] = []
  for (const region of plan.regions) {
    const top = Math.round(region.box.y)
    const bottom = Math.round(region.box.y + region.box.height)
    if (bottom - top > 4096) throw Error('clone_section_requires_subdivision')
    const crop = await sharp(png)
      .extract({
        left: 0,
        top,
        width: plan.width,
        height: Math.min(meta.height!, bottom) - top
      })
      .png()
      .toBuffer()
    output.push({ ...region, png: crop, digest: imageDigest(crop) })
  }
  return output
}
/** Actual native output is cropped at the ORIGINAL boundaries; changed heights cannot hide in rescaling. */
export async function compareSectionImages(input: {
  reference: Buffer
  rendered: Buffer
  width: number
  masks: CloneBox[]
}) {
  const reference = await checkedImage(input.reference, input.width)
  const rendered = await checkedImage(input.rendered, input.width)
  const a = await sharp(reference).raw().toBuffer({ resolveWithObject: true })
  const b = await sharp(rendered).raw().toBuffer({ resolveWithObject: true })
  const width = a.info.width,
    height = a.info.height
  if (width !== b.info.width || height !== b.info.height)
    throw Error('clone_render_geometry_mismatch')
  const mask = new Uint8Array(width * height)
  for (const candidate of input.masks) {
    const box = cloneBoxSchema.parse(candidate)
    if (
      box.x < 0 ||
      box.y < 0 ||
      box.x + box.width > width + 1 ||
      box.y + box.height > height + 1
    )
      throw Error('clone_mask_outside_section')
    for (
      let y = Math.floor(box.y);
      y < Math.min(height, Math.ceil(box.y + box.height));
      y++
    )
      for (
        let x = Math.floor(box.x);
        x < Math.min(width, Math.ceil(box.x + box.width));
        x++
      )
        mask[y * width + x] = 1
  }
  const left = Buffer.from(a.data),
    right = Buffer.from(b.data),
    heat = Buffer.alloc(width * height * 3)
  let masked = 0
  const luma = (data: Buffer, i: number) =>
    data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722
  for (let pixel = 0; pixel < mask.length; pixel++) {
    const i = pixel * 3
    if (mask[pixel]) {
      masked++
      left.fill(128, i, i + 3)
      right.fill(128, i, i + 3)
    }
    const delta = Math.min(255, Math.abs(luma(left, i) - luma(right, i)) * 3)
    heat[i] = delta
    heat[i + 1] = 0
    heat[i + 2] = 0
  }
  // Local-window SSIM, not a global average that overlooks a missing small section.
  let score = 0,
    windows = 0
  const c1 = (0.01 * 255) ** 2,
    c2 = (0.03 * 255) ** 2
  for (let y = 0; y < height; y += 8)
    for (let x = 0; x < width; x += 8) {
      const av: number[] = [],
        bv: number[] = []
      for (let yy = y; yy < Math.min(height, y + 8); yy++)
        for (let xx = x; xx < Math.min(width, x + 8); xx++) {
          const i = (yy * width + xx) * 3
          av.push(luma(left, i))
          bv.push(luma(right, i))
        }
      const count = av.length,
        ma = av.reduce((n, v) => n + v, 0) / count,
        mb = bv.reduce((n, v) => n + v, 0) / count
      let va = 0,
        vb = 0,
        cov = 0
      av.forEach((v, i) => {
        va += (v - ma) ** 2
        vb += (bv[i] - mb) ** 2
        cov += (v - ma) * (bv[i] - mb)
      })
      const denominator = Math.max(1, count - 1)
      score +=
        ((2 * ma * mb + c1) * ((2 * cov) / denominator + c2)) /
        ((ma * ma + mb * mb + c1) * (va / denominator + vb / denominator + c2))
      windows++
    }
  const sideBySide = await sharp({
    create: { width: width * 2, height, channels: 3, background: '#ffffff' }
  })
    .composite([
      { input: reference, left: 0, top: 0 },
      { input: rendered, left: width, top: 0 }
    ])
    .png()
    .toBuffer()
  const heatmap = await sharp(heat, { raw: { width, height, channels: 3 } })
    .png()
    .toBuffer()
  return {
    referenceDigest: imageDigest(reference),
    renderDigest: imageDigest(rendered),
    maskedSsim: Math.min(1, Math.max(-1, score / windows)),
    maskShare: masked / mask.length,
    reference,
    rendered,
    sideBySide,
    heatmap
  }
}
export async function sliceNativeRender(bytes: Buffer, raw: Blueprint) {
  return sliceReference(bytes, raw)
}
