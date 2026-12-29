import { z } from 'zod'

const row = z.object({
  data: z.object({
    attributes: z.object({
      is_processing: z.boolean().nullish(),
      profile_count: z.number().int().min(0).nullish()
    })
  })
})
/** How many people are in a segment; null while Klaviyo still counts. */
export function segmentPeople(body: unknown): number | null {
  const parsed = row.safeParse(body)
  if (!parsed.success) return null
  const a = parsed.data.data.attributes
  return a.is_processing ? null : (a.profile_count ?? null)
}
