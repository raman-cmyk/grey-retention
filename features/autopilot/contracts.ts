import { z } from 'zod'

/** AUTOPILOT-001: what a visit of the worker counted in the past campaigns. */
export const studySchema = z.object({
  /** Emails sent in the last year that GROS could read. */
  sent: z.number().int().nonnegative(),
  perWeek: z.number().nonnegative(),
  sendTime: z.string().nullable(),
  /** The weekday people clicked most on; null: no clear one. */
  bestDay: z.string().nullable(),
  best: z
    .array(
      z.object({
        subject: z.string().max(300),
        date: z.iso.date(),
        clickRate: z.number().nullable(),
        perRecipient: z.number().nullable()
      })
    )
    .max(3),
  /** Emails with an offer against those without; null: too few of either. */
  offers: z
    .object({
      share: z.number(),
      withOffer: z.number(),
      without: z.number()
    })
    .nullable(),
  currency: z.string().nullable(),
  /** Already scheduled in Klaviyo. */
  scheduled: z.number().int().nonnegative()
})
export type Study = z.infer<typeof studySchema>

/** One campaign as GROS planned it, checked by code. */
export const plannedSchema = z.object({
  title: z.string().min(2).max(80),
  brief: z.string().min(2).max(600),
  date: z.iso.date(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  format: z.enum(['design', 'text']),
  productIds: z.array(z.string()).min(1).max(3),
  offer: z.string().max(40).nullable(),
  audience: z.string().min(1).max(120),
  /** Words that find a design like it. */
  words: z.array(z.string().max(40)).max(8),
  why: z.string().max(240),
  strategy: z.object({ key: z.string(), name: z.string() }).nullable(),
  /** The draft the owner wanted to keep, when it comes from one. */
  keep: z.uuid().nullable()
})
export type Planned = z.infer<typeof plannedSchema>
/** A kept draft GROS cannot place without a word from the owner. */
export type Held = { id: string; reason: string }

export const answers = [
  'final',
  'keep',
  'gros',
  'planned',
  'stopped',
  /** GROS took its own campaign out after a change of the owner. */
  'replaced'
] as const
export const itemSchema = z.object({
  id: z.uuid(),
  source: z.enum(['draft', 'autopilot']),
  answer: z.enum(answers),
  state: z.enum(['open', 'making', 'made', 'failed']),
  card_id: z.string().nullable(),
  title: z.string(),
  wish: z.string().nullable(),
  day: z.string().nullable(),
  plan: z.unknown().nullable(),
  tries: z.number().int(),
  created_at: z.string().optional(),
  error: z.string().nullable()
})
export type AutopilotItem = z.infer<typeof itemSchema>
export const itemColumns =
  'id,source,answer,state,card_id,title,wish,day,plan,tries,error,created_at'

export const runSchema = z.object({
  tenant_id: z.uuid(),
  actor_id: z.uuid(),
  state: z.enum(['studying', 'reviewing', 'running']),
  study: z.unknown().nullable(),
  problem: z.string().nullable(),
  attempts: z.number().int(),
  planned_at: z.string().nullable(),
  /** When the worker may visit this store again. */
  available_at: z.string().nullish(),
  lease_until: z.string().nullish(),
  /** The calendar at the last look, and what GROS did about his changes. */
  started_at: z.string().nullish(),
  seen: z.unknown().nullish(),
  relook: z.unknown().nullish()
})
export const claimedRunSchema = runSchema.extend({
  lease_token: z.uuid(),
  timezone: z.string()
})
export type ClaimedRun = z.infer<typeof claimedRunSchema>
