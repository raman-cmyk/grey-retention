import { z } from 'zod'
const point = z.object({ x: z.number().finite(), y: z.number().finite() })
export const orientedCloneSubjectSchema = z.object({
  centre: point,
  width: z.number().positive(),
  height: z.number().positive(),
  rotation: z.number().min(-180).max(180)
})
export type OrientedCloneSubject = z.infer<typeof orientedCloneSubjectSchema>
/** Exact projected bounds of occupied pixel squares at the measured principal-axis angle. */
export function orientedCloneSubject(
  mask: Uint8Array,
  width: number,
  height: number,
  rotation: number
): OrientedCloneSubject {
  if (mask.length !== width * height || width * height > 8000000)
    throw Error('clone_image_mask_size')
  const a = (rotation * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a),
    margin = (Math.abs(c) + Math.abs(s)) / 2
  let minU = Infinity,
    maxU = -Infinity,
    minV = Infinity,
    maxV = -Infinity
  for (let p = 0; p < mask.length; p++)
    if (mask[p]) {
      const x = (p % width) + 0.5,
        y = Math.floor(p / width) + 0.5,
        u = x * c + y * s,
        v = -x * s + y * c
      minU = Math.min(minU, u - margin)
      maxU = Math.max(maxU, u + margin)
      minV = Math.min(minV, v - margin)
      maxV = Math.max(maxV, v + margin)
    }
  const u = (minU + maxU) / 2,
    v = (minV + maxV) / 2
  return orientedCloneSubjectSchema.parse({
    centre: { x: u * c - v * s, y: u * s + v * c },
    width: maxU - minU,
    height: maxV - minV,
    rotation
  })
}
export const cloneImagePlacementSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().positive().max(10000),
  height: z.number().positive().max(10000),
  rotation: z.number().min(-360).max(360)
})
/** Preserve asset pixels and aspect ratio; position its inspected alpha centre within the measured oriented source footprint. */
export function placeCloneImage(reference: OrientedCloneSubject, raw: unknown) {
  const asset = z
      .object({
        width: z.number().positive(),
        height: z.number().positive(),
        subjectOrientation: orientedCloneSubjectSchema
      })
      .parse(raw),
    subject = asset.subjectOrientation,
    rotation = reference.rotation - subject.rotation,
    a = (rotation * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a),
    scale = Math.min(
      reference.width / subject.width,
      reference.height / subject.height
    ),
    cx = subject.centre.x * scale,
    cy = subject.centre.y * scale
  return cloneImagePlacementSchema.parse({
    x: reference.centre.x - cx * c + cy * s,
    y: reference.centre.y - cx * s - cy * c,
    width: asset.width * scale,
    height: asset.height * scale,
    rotation
  })
}
