import { z } from 'zod'

const text = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .regex(/^[^<>{}]*$/, 'Use plain text.')

const evidenceId = z.string().regex(/^[a-z]+:[a-z0-9-]{1,64}$/)
const httpsLink = z.url({ protocol: /^https$/ }).max(1500)

export const editorialPlanSchema = z.strictObject({
  objective: z.enum([
    'first_purchase',
    'repeat_purchase',
    'product_discovery',
    'launch',
    'retention',
    'education'
  ]),
  customer_moment: text(8, 240),
  why_now: text(8, 220),
  reader_takeaway: text(8, 220),
  cta: z.strictObject({ label: text(2, 70), url: httpsLink }),
  proof_ids: z.array(evidenceId).max(4),
  reference_patterns: z.array(evidenceId).max(3),
  visual_plan: z
    .array(
      z.strictObject({
        role: z.enum([
          'hero',
          'product',
          'proof',
          'education',
          'cta',
          'footer'
        ]),
        purpose: text(8, 200),
        photo_id: z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .optional()
      })
    )
    .min(2)
    .max(12)
})

export const editorialBriefSchema = editorialPlanSchema.extend({
  version: z.literal(1),
  audience: text(1, 200).nullable(),
  angle: text(8, 220),
  lead_product_id: z.uuid(),
  lead_product_title: text(1, 250),
  offer_code: text(1, 40).nullable(),
  proof: z
    .array(
      z.strictObject({
        id: evidenceId,
        text: text(1, 380),
        kind: z.enum(['catalog', 'brand_fact', 'customer_review'])
      })
    )
    .max(4),
  patterns: z
    .array(
      z.strictObject({
        id: evidenceId,
        label: text(1, 180),
        brands: z.int().min(1),
        emails: z.int().min(1)
      })
    )
    .max(3),
  playbook_version: z.string().max(100)
})

export type EditorialPlan = z.infer<typeof editorialPlanSchema>
export type EditorialBrief = z.infer<typeof editorialBriefSchema>
