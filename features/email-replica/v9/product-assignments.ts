import type { V9Art, V9Photos } from './contracts'
import type { V9Brand } from './preflight'
import type { V9ProvenMap } from './run'

export function checkV9ProductAssignments(
  proven: V9ProvenMap,
  assignments: V9Photos,
  brand: V9Brand
) {
  if (assignments.product_swaps.length)
    throw new Error('GROS cannot substitute a featured product in a v9 design.')
  const slots = new Map(
    proven.sections.flatMap((section) =>
      section.image_slots.map((slot) => [slot.slot_id, slot] as const)
    )
  )
  const scenePhotos = new Set(brand.evidence.photos.map((photo) => photo.id))
  const featured = new Map(
    brand.evidence.products.map((product) => [product.id, product])
  )
  const covered = new Set<string>()
  for (const decision of assignments.assignments) {
    const slot = slots.get(decision.slot_id)!
    const isProduct = decision.product_id !== null
    if (isProduct !== slot.needs.packshot)
      throw new Error(
        `Slot ${slot.slot_id} needs its mapped content type preserved. A product slot requires a featured catalog product.`
      )
    if (decision.product_id) {
      if (
        !featured.has(decision.product_id) ||
        decision.decision !== 'use' ||
        decision.photo_id !== null ||
        decision.crop ||
        decision.treatment.trim() ||
        decision.alternatives.length
      )
        throw new Error(
          `Slot ${slot.slot_id} requires the whole verified photo of its selected product.`
        )
      covered.add(decision.product_id)
      continue
    }
    if (
      (decision.photo_id !== null && !scenePhotos.has(decision.photo_id)) ||
      decision.alternatives.some((photo) => !scenePhotos.has(photo.photo_id))
    )
      throw new Error(
        `Slot ${slot.slot_id} refers to a photo outside the approved scene inventory.`
      )
  }
  const missing = brand.evidence.products.filter((p) => !covered.has(p.id))
  if (missing.length)
    throw new Error(
      `The reference has no verified packshot assignment for ${missing.map((p) => p.name).join(', ')}.`
    )
}

export function checkV9SceneRequests(art: V9Art) {
  for (const request of art.images)
    if (
      request.mode === 'edit_with_reference' ||
      request.reference_photo_ids.length ||
      request.label_text.length
    )
      throw new Error(
        `Slot ${request.slot_id} attempted to generate or edit verified product packaging.`
      )
}
