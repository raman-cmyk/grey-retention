import { z } from 'zod'
import { resolveLocalTime } from '@/lib/local-time'
import { addDays, findPlaybook, touchpointsFor } from './playbooks'
import { campaignFormats } from './contracts'
import { letterSchema } from '@/features/letter/letter'
import { sendProgressSchema } from './send-progress'
import type { NeedKey } from '@/features/needs/registry'

const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
/** GROS-ASK-004: room for an event or a change: what, when, where, a link. */
export const briefLimit = 600
export const setupInputSchema = z
  .object({
    mode: z.enum(['single', 'sequence', 'steal']),
    title: z.string().trim().min(2).max(120),
    brief: z.string().trim().max(briefLimit),
    /** What GROS filled in as the brief (an old email's subject). */
    prefill: z.string().trim().max(briefLimit).optional(),
    date: z.iso.date(),
    time: clock,
    occurrence: z.enum(['earlier', 'later']).optional(),
    channel: z.enum(campaignFormats),
    playbook: z.string().max(80).nullable(),
    intensity: z.enum(['light', 'balanced', 'aggressive']),
    productIds: z.array(z.string().min(1).max(120)).max(3),
    audience: z.string().max(120),
    offerCode: z.string().max(40).nullable(),
    referenceOffer: z.literal('none').optional(),
    /** GROS-ASK-001: he sends customers his own words (an apology, a thank-you). */
    messageOnly: z.literal(true).optional(),
    /** GROS-ASK-003: the text email he read: exactly this one is made. */
    letter: letterSchema.optional(),
    /** Resumable Send an email conversation; never executed as a build plan. */
    conversation: sendProgressSchema.optional(),
    reference: z.uuid().nullable(),
    references: z.record(z.string().regex(/^\d{1,2}$/), z.uuid()),
    skipped: z.array(z.number().int().min(0).max(19)).max(20)
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.mode === 'sequence' && !findPlaybook(v.playbook ?? ''))
      ctx.addIssue({
        code: 'custom',
        path: ['playbook'],
        message: 'Choose a sequence.'
      })
    if (v.mode === 'steal' && v.channel !== 'email_design')
      ctx.addIssue({
        code: 'custom',
        path: ['reference'],
        message: 'Choose an email design.'
      })
    if (new Set(v.productIds).size !== v.productIds.length)
      ctx.addIssue({
        code: 'custom',
        path: ['productIds'],
        message: 'Choose each product once.'
      })
  })
export type SetupInput = z.infer<typeof setupInputSchema>
/**
 * GROS-ASK-001: a text email that says what the owner told GROS. It may show no
 * product, and has a discount only when he gives one.
 */
export const isMessage = (
  input: Pick<SetupInput, 'mode' | 'channel' | 'messageOnly'>
) =>
  !!input.messageOnly &&
  input.mode === 'single' &&
  input.channel === 'email_text'

/** GROS-ASK-005: an email in his own words can be about no product at all. */
export const needsProduct = (input: Pick<SetupInput, 'mode' | 'messageOnly'>) =>
  !input.messageOnly || input.mode !== 'single'

/** The needs (`features/needs/registry.ts`) a setup is refused without. */
export const setupNeedKeys = [
  'klaviyo',
  'product',
  'codes'
] as const satisfies readonly NeedKey[]
export type SetupNeedKey = (typeof setupNeedKeys)[number]

/** A refusal the owner can fix right there: the screen offers how. */
export class SetupNeed extends Error {
  constructor(
    message: string,
    readonly need: SetupNeedKey
  ) {
    super(message)
  }
}

/** The need a refused setup call names, if any. */
export function setupNeedOf(error: unknown): SetupNeedKey | null {
  const need = (error as { need?: unknown } | null)?.need
  return setupNeedKeys.find((key) => key === need) ?? null
}
export const setupTargetSchema = z
  .object({ id: z.uuid(), revision: z.number().int().positive() })
  .strict()
export const setupRowSchema = z.object({
  id: z.uuid(),
  revision: z.number().int().positive(),
  state: z.enum(['draft', 'submitted', 'archived']),
  input: setupInputSchema,
  timezone: z.string(),
  result: z.unknown().nullable(),
  created_at: z.string(),
  updated_at: z.string()
})
export type SetupRow = z.infer<typeof setupRowSchema>
export type SetupMessage = {
  index: number
  title: string
  goal: string
  channel: SetupInput['channel']
  date: string
  time: string
  instant: string
  reference: string | null
  skipped: boolean
  reason: string | null
}
/** Recomputed on the server from the library; browser-supplied touchpoints are never executed. */
export function setupMessages(
  input: SetupInput,
  timezone: string,
  now = Date.now()
): SetupMessage[] {
  const p =
    input.mode === 'sequence' ? findPlaybook(input.playbook ?? '') : null
  const points = p
    ? touchpointsFor(p, input.intensity)
    : [
        {
          day: 0,
          title: input.title,
          goal: input.brief,
          channel: input.channel
        }
      ]
  if (!points.length || points.length > 16)
    throw new Error('Choose a sequence with up to 16 messages.')
  if (input.skipped.some((i) => !points[i]))
    throw new Error('A skipped message is no longer in this sequence.')
  if (
    Object.keys(input.references).some(
      (i) => !points[Number(i)] || points[Number(i)]!.channel !== 'email_design'
    )
  )
    throw new Error(
      'Choose designs only for the designed emails in this sequence.'
    )
  return points.map((tp, index) => {
    const date = addDays(input.date, tp.day)
    const followUp = 'needsNonOpeners' in tp && tp.needsNonOpeners
    const skipped = !!followUp || input.skipped.includes(index)
    // Explicitly skipped rows need not resolve a nonexistent DST wall time.
    const instant = skipped
      ? ''
      : resolveLocalTime(`${date}T${input.time}`, timezone, input.occurrence)!
    if (!skipped && Date.parse(instant) < now + 15 * 60_000)
      throw new Error(
        `${tp.title} is in the past or less than 15 minutes away. Move the date or skip that message.`
      )
    return {
      index,
      title: tp.title,
      goal: tp.goal,
      channel: tp.channel,
      date,
      time: input.time,
      instant,
      reference:
        tp.channel === 'email_design'
          ? (input.references[String(index)] ?? input.reference)
          : null,
      skipped,
      reason: followUp
        ? 'After the original sends, create this follow-up for non-openers in Klaviyo.'
        : skipped
          ? 'Skipped by you'
          : tp.channel === 'sms'
            ? 'Review SMS consent and schedule this draft in Klaviyo.'
            : null
    }
  })
}
export type SetupPreview = {
  timezone: string
  messages: SetupMessage[]
  products: { id: string; title: string }[]
  audience: { id: string; label: string }
  offer: { id: string; code: string; percent: number } | null
  warnings: string[]
}
/**
 * A part that is only a price, a date, an offer or an audience. Whatever is
 * not plainly one of these counts as the owner's idea: his words win.
 */
const launchFacts = [
  /^(?:price|cost|offer|discount|code|audience|segment|date|time|launch|start|end)s?\s*[:=]/i,
  /^(?:(?:the|price|costs?|is|only|now|just|from|at|for|save|get)\s+)*[$€£]?\s?\d[\d.,]*\s?(?:[$€£%]|usd|eur|gbp|dollars?|euros?|percent)?(?:\s+off)?(?:\s+with(?:\s+code)?\s+\S+)?$/i,
  /^(?:(?:no|with|without|plus)\s+)?(?:offers?|discounts?|free shipping|code\s+\S+)$/i,
  /^(?:(?:launch(?:es|ing)?|starts?|ends?|live|goes|on|by|until|from|at|this|next|the)\s+)*(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|today|tomorrow|soon|week|month|(?:jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]*(?:\s+\d{1,2}(?:st|nd|rd|th)?)?|\d{1,2}(?::\d\d)?\s?(?:am|pm))(?:\s+(?:at\s+)?\d{1,2}(?::\d\d)?\s?(?:am|pm)?)?$/i,
  /^(?:for|to)\s+(?:(?:our|all|the|my|active|email|engaged|repeat|vip|\d+|days?)\s+)*(?:vips?|subscribers?|customers?|buyers?|everyone|list|segment|days?)$/i,
  /^[\d\s.,:/-]+$/
]
/**
 * The idea the owner typed himself, or nothing. Text GROS put in the box is
 * not his, and a sequence's launch details may be facts only: they still go
 * to the writer with the brief.
 */
export const typedBrief = (
  input: Pick<SetupInput, 'mode' | 'prefill'> | null,
  brief: string
) =>
  input?.prefill && input.prefill.trim() === brief.trim()
    ? ''
    : input?.mode === 'sequence'
      ? brief
          .replace(/^Product: [^\n]*(?:\n|$)/, '')
          .split(/[\n;]|[.,](?=\s|$)/)
          .map((part) => part.trim())
          .filter((part) => part && !launchFacts.some((f) => f.test(part)))
          .join('. ')
          .trim()
      : brief
/** Marks a plan made from a campaign setup, not by the 15-day planner. */
export const setupPlanSummary = 'Owner-confirmed campaign setup'
export type SetupResult = {
  jobs: { index: number; kind: 'email' | 'reference'; id: string }[]
  plannedSms: number
}
export const setupResultSchema = z.object({
  jobs: z.array(
    z.object({
      index: z.number().int(),
      kind: z.enum(['email', 'reference']),
      id: z.uuid()
    })
  ),
  plannedSms: z.number().int().nonnegative()
})
