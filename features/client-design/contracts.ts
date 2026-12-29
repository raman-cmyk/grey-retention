import { z } from 'zod'
import { stealEmailDesignSkillName } from './skill'

export const designJobType = z.enum([
  'steal',
  'one_message',
  'sequence_step',
  'onboard_brand',
  'label_reference'
])
export const designSection = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,48}$/),
  kind: z.enum(['image', 'live_text', 'button']),
  html: z.string().min(1).max(100000),
  link: z.string().max(1500).nullable(),
  alt: z.string().max(240).nullable()
})
const digest = z.string().regex(/^[0-9a-f]{64}$/)
const plainCopyText = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .regex(/^[^<>{}]*$/, 'Use plain copy without HTML or tags.')
export const campaignCopy = z.strictObject({
  lead_product_id: z.uuid(),
  angle: plainCopyText(8, 220),
  offer_code: z.string().trim().min(1).max(40).optional(),
  subject: plainCopyText(3, 60),
  preview_text: plainCopyText(12, 140),
  blocks: z
    .array(
      z.strictObject({
        id: z.string().regex(/^[a-z0-9_-]{1,48}$/),
        text: plainCopyText(2, 400)
      })
    )
    .min(2)
    .max(18)
})
const fidelityScore = z.int().min(0).max(100)
export const wholeEmailReview = z.strictObject({
  section_order_and_rhythm: fidelityScore,
  hierarchy_and_typography: fidelityScore,
  artwork_and_product_layout: fidelityScore,
  spacing_and_details: fidelityScore,
  remaining_differences: z.array(z.string().trim().min(8).max(280)).max(8)
})
export const stealSkillReview = z.strictObject({
  skill: z.literal(stealEmailDesignSkillName),
  skill_entry_sha256: digest,
  skill_revision: digest,
  reference_sha256: digest,
  preview_sha256: digest,
  canvas_width_px: z.int().positive().max(1200),
  total_height_px: z.int().positive().max(20000),
  whole_email: wholeEmailReview.optional(),
  sections: z
    .array(
      z.strictObject({
        ordinal: z.int().min(1).max(40),
        top_px: z.int().nonnegative().max(20000),
        bottom_px: z.int().positive().max(20000),
        map_check_passed: z.boolean(),
        score: z.int().min(0).max(100),
        major_or_critical_issues: z.array(z.string().max(280)).max(10)
      })
    )
    .min(1)
    .max(40),
  defining_details: z
    .array(
      z.strictObject({
        detail: z.string().trim().min(8).max(300),
        present: z.boolean()
      })
    )
    .min(1)
    .max(16),
  images: z
    .array(
      z.strictObject({
        asset_id: z.uuid(),
        inspected_at_render_size: z.boolean(),
        promotional_text: z.array(z.string().trim().min(1).max(260)).max(12)
      })
    )
    .max(30),
  content_flags: z.array(z.string().trim().min(1).max(300)).max(20)
})
const inspectedImages = stealSkillReview.shape.images
/** FLOW-DESIGN-001: what Claude checked in a flow email it designed. */
export const flowReview = z.strictObject({
  preview_sha256: digest,
  fits_the_moment: fidelityScore,
  matches_the_pack: fidelityScore,
  hierarchy_and_type: fidelityScore,
  spacing_and_details: fidelityScore,
  remaining_differences: wholeEmailReview.shape.remaining_differences,
  images: inspectedImages,
  content_flags: stealSkillReview.shape.content_flags
})
export const designCandidate = z.strictObject({
  job_id: z.uuid(),
  lease_token: z.uuid(),
  version: z.int().min(1).max(99),
  html: z.string().min(1).max(100000),
  sections: z.array(designSection).min(1).max(24),
  asset_ids: z.array(z.uuid()).max(30),
  subject: z.string().trim().min(1).max(90),
  preview_text: z.string().trim().min(1).max(160),
  copy_review_id: digest.optional(),
  notes: z.string().max(2000).default('')
})
export const designSubmission = designCandidate.extend({
  skill_review: stealSkillReview.optional(),
  flow_review: flowReview.optional(),
  review_note: z.string().trim().min(1).max(760).optional()
})
export const addDesignAsset = z.strictObject({
  job_id: z.uuid(),
  lease_token: z.uuid(),
  image_url: z.url({ protocol: /^https$/ }).max(2500),
  role: z.enum(['catalog', 'generated', 'lifestyle']),
  prompt: z.string().max(2000).optional(),
  product_id: z.uuid().optional(),
  source_photo_id: digest.optional()
})
export type DesignSubmission = z.infer<typeof designSubmission>
export type CampaignCopy = z.infer<typeof campaignCopy>
export type DesignIssue = {
  check: string
  message: string
  where?: string
  found?: string
  allowed?: string
}

const allowedByCheck: Record<string, string> = {
  markup: 'Email-safe tables, text, links and inline CSS.',
  links: 'A tracked HTTPS store URL.',
  prices: 'The linked catalog product’s current or compare-at price.',
  products:
    'A clean synced photo, verified cutout, or generated image linked to the product’s synced source.',
  claims: 'A current catalog name or a fact approved for this brand.',
  images: 'A reachable, registered image with descriptive alt text.',
  visual:
    'The full mobile reference and render, with the visual differences resolved.',
  mobile: 'A readable 375 px layout with every section visible.',
  footer: 'The footer GROS adds. Leave your own footer out of the HTML.',
  copy: 'Copy that passes review_copy and matches the marked HTML.'
}

export function locateDesignIssue(issue: DesignIssue) {
  return {
    ...issue,
    where: issue.where ?? 'full_html',
    found: issue.found ?? issue.message,
    allowed:
      issue.allowed ??
      allowedByCheck[issue.check] ??
      'Correct the property described in this check.'
  }
}
