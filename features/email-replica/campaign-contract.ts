import { z } from 'zod'
import { localDateTime, resolveLocalTime } from '@/lib/local-time'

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
    occurrence: z.enum(['earlier', 'later']).optional()
  })
  .strict()
export type CampaignEdits = z.infer<typeof campaignEditSchema>
export const referenceCampaignSchema = z.object({
  id: z.uuid(),
  tenant_id: z.uuid(),
  actor_id: z.uuid(),
  reference_id: z.uuid(),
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
      links: z.array(z.string())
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
/** Only explicit owner actions can restart an unconfirmed model attempt.
 * Provider delivery or scheduling intent always requires reconciliation. */
export function canRetryCampaignGeneration(
  row: Pick<ReferenceCampaign, 'state' | 'checkpoint' | 'draft' | 'source_path'>
) {
  if ('delivery' in row.checkpoint || row.checkpoint.scheduleStarted)
    return false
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
export const campaignIsActive = (state: ReferenceCampaign['state']) =>
  !['ready', 'scheduled', 'failed', 'unknown'].includes(state)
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
