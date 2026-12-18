import { z } from 'zod'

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
export const designSubmission = z.strictObject({
  job_id: z.uuid(),
  lease_token: z.uuid(),
  version: z.int().min(1).max(9),
  html: z.string().min(1).max(100000),
  sections: z.array(designSection).min(1).max(24),
  asset_ids: z.array(z.uuid()).max(30),
  subject: z.string().trim().min(1).max(90),
  preview_text: z.string().trim().min(1).max(160),
  notes: z.string().max(2000).default('')
})
export const addDesignAsset = z.strictObject({
  job_id: z.uuid(),
  lease_token: z.uuid(),
  image_url: z.url({ protocol: /^https$/ }).max(1500),
  role: z.enum(['catalog', 'generated', 'lifestyle']),
  prompt: z.string().max(2000).optional()
})
export type DesignSubmission = z.infer<typeof designSubmission>
export type DesignIssue = { check: string; message: string }
