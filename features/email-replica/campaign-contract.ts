import { z } from 'zod'
import { editorialBriefSchema } from '@/features/client-design/editorial-contract'
import { localDateTime, resolveLocalTime } from '@/lib/local-time'

export const sectionKinds = [
  'Reviews',
  'Products',
  'Discount code',
  'Founder note',
  'Big image',
  'Text',
  'FAQ',
  'Gift card',
  'Custom'
] as const
const safeSectionText = (limit: number) =>
  z
    .string()
    .trim()
    .max(limit)
    .refine((value) => !/\{[%{]/u.test(value), 'Use plain text in sections.')
const sectionUrl = z
  .url({ protocol: /^https$/ })
  .max(2000)
  .refine((value) => !/[{}]/u.test(value))
export const campaignSectionSchema = z
  .strictObject({
    kind: z.enum(sectionKinds),
    after: z.number().int().min(0).max(29),
    heading: safeSectionText(120).refine(Boolean, 'Add a section heading.'),
    body: safeSectionText(1000),
    image: sectionUrl.optional(),
    reviewLayout: z.enum(['quote', 'cards', 'photo', 'rating']).optional(),
    rating: z.number().min(1).max(5).optional(),
    link: sectionUrl.optional(),
    cta: safeSectionText(48).optional()
  })
  .refine(
    (section) => !!(section.body || section.image),
    'Add copy or an image.'
  )
  .refine((section) => {
    if (section.kind !== 'Reviews')
      return !section.reviewLayout && section.rating == null
    if (section.reviewLayout === 'rating') return section.rating != null
    if (section.reviewLayout === 'photo') return !!section.image
    if (section.reviewLayout === 'cards')
      return (
        section.body.split(/\n\s*\n/).filter((text) => text.trim()).length === 3
      )
    return true
  }, 'Complete the fields for the chosen review layout.')
export type CampaignSection = z.infer<typeof campaignSectionSchema>

export const campaignCopyPosition = z.number().int().min(0).max(79)
export const campaignCopyText = z
  .string()
  .trim()
  .min(1)
  .max(400)
  .refine(
    (value) => !/\{[%{]|[\r\n]/u.test(value),
    'Use one line of plain text.'
  )
const campaignCopyEditSchema = z.strictObject({
  position: campaignCopyPosition,
  text: campaignCopyText
})
export type CampaignCopyEdit = z.infer<typeof campaignCopyEditSchema>
/** One picture of the design, replaced by a photo the owner agreed to. */
export const campaignPictureEditSchema = z.strictObject({
  position: z.number().int().min(0).max(199),
  to: sectionUrl,
  alt: safeSectionText(160)
})
export type CampaignPictureEdit = z.infer<typeof campaignPictureEditSchema>
export type CampaignCopyField = CampaignCopyEdit & {
  kind: 'Text' | 'Heading' | 'Link text'
}

export const campaignEditSchema = z
  .object({
    subject: z.string().trim().min(1).max(120),
    preview: z.string().trim().max(200),
    links: z
      .array(
        z
          .object({
            from: z.string().url().max(2000),
            to: z.string().url().max(2000)
          })
          .strict()
      )
      .max(40),
    date: z.iso.date().or(z.literal('')),
    time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
    audience: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,64}$/)
      .or(z.literal('')),
    occurrence: z.enum(['earlier', 'later']).optional(),
    sections: z.array(campaignSectionSchema).max(4).optional(),
    copy: z.array(campaignCopyEditSchema).max(80).optional(),
    images: z.array(campaignPictureEditSchema).max(24).optional()
  })
  .strict()
export type CampaignEdits = z.infer<typeof campaignEditSchema>
export const referenceCampaignSchema = z.object({
  id: z.uuid(),
  tenant_id: z.uuid(),
  actor_id: z.uuid(),
  reference_id: z.uuid(),
  created_at: z.string().optional(),
  revision: z.number().int().positive(),
  timezone: z.string(),
  state: z.enum([
    'capturing',
    'generating',
    'repairing',
    'rendering',
    'ready',
    'pushing',
    'scheduling',
    'scheduled',
    'pulling_back',
    'failed',
    'unknown'
  ]),
  progress: z.string(),
  error: z.string().nullable(),
  draft: z
    .object({
      subject: z.string(),
      preview: z.string(),
      html: z.string(),
      links: z.array(z.string()),
      editorial_brief: editorialBriefSchema.nullable().catch(null).optional()
    })
    .nullable(),
  edits: campaignEditSchema.nullable(),
  checkpoint: z.record(z.string(), z.unknown()),
  send_at: z.string().nullable(),
  image_path: z.string().nullable(),
  phone_path: z.string().nullable(),
  source_path: z.string().nullable(),
  available_at: z.string().default('1970-01-01T00:00:00Z'),
  attempts: z.number().int().nonnegative().default(0),
  lease_token: z.uuid().nullable(),
  lease_until: z.string().nullable()
})
export type ReferenceCampaign = z.infer<typeof referenceCampaignSchema>
export function v9DesignBudgetStopped(
  row: Pick<ReferenceCampaign, 'state' | 'checkpoint'> & {
    error?: string | null
  }
) {
  return (
    row.state === 'failed' &&
    row.checkpoint.referenceEngine === 'v9_html' &&
    / stopped \(cap_reached\)\./.test(row.error ?? '')
  )
}
/** Only explicit owner actions can restart an unconfirmed model attempt.
 * Provider delivery or scheduling intent always requires reconciliation. */
export function canRetryCampaignGeneration(
  row: Pick<
    ReferenceCampaign,
    'state' | 'checkpoint' | 'draft' | 'source_path'
  > & {
    error?: string | null
  }
) {
  if (
    v9DesignBudgetStopped(row) ||
    (row.state === 'failed' &&
      row.checkpoint.referenceEngine === 'v9_html' &&
      (/GROS could not use this saved model request\.$/.test(row.error ?? '') ||
        z
          .object({ layoutPreview: z.literal(true) })
          .safeParse(row.checkpoint.v9).success)) ||
    'delivery' in row.checkpoint ||
    row.checkpoint.scheduleStarted
  )
    return false
  if (row.checkpoint.referenceEngine === 'client_claude')
    return (
      row.state === 'failed' &&
      !row.checkpoint.ownerAccepted &&
      !('pullbackStarted' in row.checkpoint)
    )
  if (row.state === 'failed') return true
  return (
    row.state === 'unknown' &&
    row.draft === null &&
    !!row.source_path &&
    row.checkpoint.replica !== null &&
    typeof row.checkpoint.replica === 'object' &&
    !Array.isArray(row.checkpoint.replica)
  )
}
/** Any saved Claude draft can be taken over by the owner, held or unfinished. */
export const canAcceptClientDraft = (
  row: Pick<ReferenceCampaign, 'state' | 'checkpoint' | 'draft'>
) =>
  row.checkpoint.referenceEngine === 'client_claude' &&
  !!row.draft &&
  (row.state === 'failed' || row.state === 'generating')
export const campaignIsActive = (state: ReferenceCampaign['state']) =>
  !['ready', 'scheduled', 'failed', 'unknown'].includes(state)
/** How far the push to Klaviyo is, from what each step really saved:
 * 1 the email and its pictures, 2 the campaign with its audience, 3 the send
 * time asked for, 4 read back from Klaviyo. Null when nothing was pushed. */
export function deliveryProgress(
  row: Pick<ReferenceCampaign, 'state' | 'checkpoint' | 'available_at'>,
  now = Date.now()
): { done: number; waiting: boolean } | null {
  const saved = z
    .object({
      state: z.string().optional(),
      templates: z.array(z.unknown()).optional()
    })
    .safeParse(row.checkpoint.delivery).data
  if (row.state === 'unknown' && !saved) return null
  if (
    !['pushing', 'scheduling', 'scheduled', 'pulling_back', 'unknown'].includes(
      row.state
    )
  )
    return null
  const drafted = saved?.state === 'drafted'
  const done =
    row.state === 'scheduled'
      ? 4
      : row.checkpoint.scheduleStarted === true
        ? 3
        : row.state === 'pushing'
          ? // A campaign pulled back to draft starts its push again.
            !drafted && saved?.templates?.length
            ? 1
            : 0
          : drafted
            ? 2
            : saved?.templates?.length
              ? 1
              : 0
  return {
    done,
    // The push stopped for a moment, and its next try is saved for later.
    waiting: row.state === 'pushing' && Date.parse(row.available_at) > now
  }
}
export function sendInstant(
  edits: CampaignEdits,
  timezone: string,
  now = Date.now(),
  minimumMs = 15 * 60000
) {
  if (!edits.date) throw new Error('Choose a send date.')
  const value = resolveLocalTime(
    `${edits.date}T${edits.time}`,
    timezone,
    edits.occurrence
  )
  if (Date.parse(value!) < now + minimumMs)
    throw new Error(
      minimumMs === 15 * 60000
        ? 'Choose a send time at least 15 minutes from now.'
        : 'The send time is too close or has passed. Choose a later time.'
    )
  return value!
}
export function localSendLabel(instant: string, timezone: string) {
  return `${localDateTime(instant, timezone).replace('T', ' at ')} (${timezone})`
}
