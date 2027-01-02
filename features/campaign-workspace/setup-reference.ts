import { z } from 'zod'
/** Dynamic owner data for the existing registered reference builder, never a new prompt base. */
export const setupReferenceSchema = z.object({
  id: z.uuid(),
  title: z.string().max(120),
  brief: z.string().max(600),
  goal: z.string().max(600),
  date: z.iso.date(),
  time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  occurrence: z.enum(['earlier', 'later']).optional(),
  products: z
    .array(z.object({ id: z.string().max(120), title: z.string().max(200) }))
    .max(3),
  offer: z
    .object({
      id: z.string(),
      code: z.string().max(40),
      percent: z.number().int().min(1).max(100)
    })
    .nullable(),
  omitPrices: z.literal(true).optional(),
  audience: z.object({
    id: z.string().max(120),
    label: z.string(),
    excluded: z.array(z.string()).max(5).optional()
  })
})
export function setupReference(checkpoint: Record<string, unknown>) {
  const parsed = setupReferenceSchema.safeParse(checkpoint.setup)
  return parsed.success ? parsed.data : null
}
/**
 * GROS-ASK-005: a designed email about no product (an open day, a store-wide
 * sale). His own words, else undefined: only such an email is saved without one.
 */
export const ownMessageOf = (
  setup: Pick<z.infer<typeof setupReferenceSchema>, 'products' | 'brief'> | null
) => (setup && !setup.products.length ? setup.brief : undefined)
export function setupReferenceBrief(checkpoint: Record<string, unknown>) {
  const setup = setupReference(checkpoint)
  return setup
    ? JSON.stringify({
        goal: setup.goal,
        ownerBrief: setup.brief,
        rule: 'Use only the selected products and offer in the prepared store context. No offer means no discount. Adapt the complete reference layout with our own assets and new copy.'
      })
    : null
}
