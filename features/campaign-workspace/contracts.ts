import { z } from 'zod'
import { mixKinds } from './month-mix'

export const campaignFormats = ['email_design', 'email_text', 'sms'] as const
/** Five emails a week across the longest month, rounded to whole emails. */
export const maxPlanCampaigns = Math.round((5 * 31) / 7)
export const campaignPlanSchema = z.object({
  title: z.string().min(1).max(120),
  campaigns: z
    .array(
      z.object({
        date: z.iso.date(),
        title: z.string().min(2).max(80),
        channel: z.enum(campaignFormats),
        goal: z.string().min(1).max(180),
        reference: z.uuid().nullable(),
        /** GROS-ASK-002: only news for customers (a late order): it sells nothing. */
        update: z.boolean().nullish(),
        /** CAMP-MONTH-001: what it is for, so the mix he set can be counted. */
        kind: z.enum(mixKinds).nullish(),
        /** Names as the store writes them; the app matches them itself. */
        products: z.array(z.string().max(120)).max(3).nullish(),
        /** A saved discount code. */
        offer: z.string().max(60).nullish(),
        /** A Klaviyo segment. */
        audience: z.string().max(120).nullish(),
        /** Subject words that find designs for this email. */
        design_words: z.array(z.string().max(40)).max(6).nullish()
      })
    )
    .min(1)
    .max(maxPlanCampaigns)
})
export const campaignChoicesSchema = z.object({
  question: z.string().min(1).max(200),
  fields: z
    .array(
      z.object({
        label: z.string().min(1).max(80),
        options: z.array(z.string().min(1).max(100)).min(2).max(6)
      })
    )
    .min(1)
    .max(4)
})
export type CampaignPlan = z.infer<typeof campaignPlanSchema>
export type CampaignChoices = z.infer<typeof campaignChoicesSchema>
/** GROS-ASK-004: what a question of GROS is about: a card, or a `detail`. */
export const askAbouts = [
  'products',
  'offer',
  'audience',
  'date',
  'detail'
] as const
export type AskAbout = (typeof askAbouts)[number]
/**
 * CAMP-SEND-001: what the owner said about one email, in the store's own
 * names. Null or empty: not said. The app asks him to confirm each part.
 */
export const heardEmailSchema = z.object({
  /** GROS-ASK-004: another email than the one on the cards. */
  new_email: z.boolean().nullish(),
  /** GROS-ASK-001: a short name for this email, from his words. */
  title: z.string().max(80).nullish(),
  products: z.array(z.string().min(1).max(200)).max(3),
  /** A code, or "none" when he wants no discount code. */
  offer: z.string().min(1).max(80).nullable(),
  /**
   * OFFER-CODES-001: a new code he wants made in his store: a name GROS
   * proposes, and only what he said about the percent and the last day.
   */
  new_code: z
    .object({
      code: z.string().max(80),
      percent: z.number().nullable(),
      last_day: z.string().max(40).nullable()
    })
    .nullish(),
  message: z.string().max(2000).nullable(),
  audience: z.string().min(1).max(200).nullable(),
  /** GROS-ASK-001: who he described, when no audience in the list fits. */
  who: z.string().max(160).nullish(),
  /** GROS-ASK-003: GROS decides how it reads best: a letter or a design. */
  format: z.enum(['text', 'design']).nullish(),
  /**
   * GROS-ASK-004: everything GROS still wants to know for this very email, in
   * order and in its own words. Null: the list stays as it was.
   */
  ask: z
    .array(
      z.object({
        about: z.enum(askAbouts),
        question: z.string().min(1).max(400),
        options: z.array(z.string().min(1).max(100)).max(8).nullish()
      })
    )
    .max(10)
    .nullish(),
  /** GROS-ASK-004: words in the subject of emails like this, for designs. */
  design_words: z.array(z.string().max(40)).max(8).nullish(),
  /** GROS-ASK-003: what to change in the written email he is reading. */
  rewrite: z.string().max(300).nullish(),
  /**
   * CAMP-SEQ-PLAN-001: messages of a sequence he wants out of the plan, or
   * back in it, by their exact titles.
   */
  messages: z
    .object({
      remove: z.array(z.string().max(200)).max(20),
      back: z.array(z.string().max(200)).max(20)
    })
    .nullish(),
  date: z.iso.date().nullable(),
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullable()
})
export type HeardEmail = z.infer<typeof heardEmailSchema>
export const campaignUiSchema = z.discriminatedUnion('type', [
  heardEmailSchema.extend({ type: z.literal('email') }),
  campaignPlanSchema.extend({ type: z.literal('plan') }),
  campaignChoicesSchema.extend({ type: z.literal('choices') })
])
export type CampaignFormat = (typeof campaignFormats)[number]
export type MoveKind = 'plan' | 'build' | 'sms' | 'reference' | 'provider'
export type CampaignCard = {
  id: string
  title: string
  channel: CampaignFormat
  /**
   * CAMP-LOOK-001: an email that lives in Klaviyo and was not read yet, so
   * nobody knows if it is text or a design. Never shown as either.
   */
  formatUnknown?: boolean
  state: 'scheduled' | 'sent' | 'ready' | 'draft' | 'working' | 'failed'
  statusLabel?: string
  date: string | null
  time: string | null
  subject: string | null
  html: string | null
  text: string | null
  href: string
  chat?: string
  setupId?: string
  referenceCampaign?: string
  referenceDesign?: string
  klaviyoCampaignId?: string
  /** The message in Klaviyo that holds the design, when GROS has no copy. */
  klaviyoMessageId?: string
  /**
   * KLV-MIRROR: a campaign that lives only in Klaviyo and is not sent or
   * scheduled (made there, or cancelled there).
   */
  klaviyoStatus?: 'draft' | 'cancelled'
  removal?: {
    kind: 'local' | 'reference' | 'build' | 'campaign' | 'provider'
    message?: string
  }
  removalPending?: boolean
  /**
   * CAMP-MOVE-001: how this campaign gets another day; missing when it can
   * not. `live`: Klaviyo has it scheduled, so its date changes there too.
   */
  move?: { kind: MoveKind; live: boolean }
  /** The day an idea of a chat had there, before he moved it. */
  planned?: string
  /** Its move to another day is being done in Klaviyo right now. */
  moving?: boolean
  audienceLabel?: string
  previewText?: string
  /** The name the owner gave it in its setup, when the subject is another. */
  setupTitle?: string
  /** CAMP-NAME-001: what an email that is not written yet is about. */
  brief?: string
  /** What GROS made it with, so an idea is not suggested again. */
  uses?: { productIds: string[]; offerCode: string | null }
  results?: {
    currency: string | null
    revenue: number | null
    orders: number | null
    openRate: number | null
    clickRate: number | null
    recipients: number | null
    readAt: string | null
    topSection?: string
  }
}
export const campaignStateLabels: Record<CampaignCard['state'], string> = {
  scheduled: 'Scheduled',
  sent: 'Sent',
  ready: 'Ready · unscheduled',
  draft: 'Draft',
  working: 'Creating',
  failed: 'Needs attention'
}

export function compareCampaigns(a: CampaignCard, b: CampaignCard) {
  return (
    (a.date ?? '9999').localeCompare(b.date ?? '9999') ||
    (a.time ?? '99:99').localeCompare(b.time ?? '99:99') ||
    a.title.localeCompare(b.title) ||
    a.id.localeCompare(b.id)
  )
}
export const formatLabel: Record<CampaignFormat, string> = {
  email_design: 'Designed email',
  email_text: 'Text email',
  sms: 'SMS'
}
/** The kind of a campaign in one word, for the list and the calendar. */
export function cardKind(
  card: Pick<CampaignCard, 'channel' | 'formatUnknown'>
) {
  if (card.formatUnknown) return 'Email'
  return { email_design: 'Design', email_text: 'Text', sms: 'SMS' }[
    card.channel
  ]
}

/** Strict calendar dates, kept as local days rather than parsed in host time. */
export function monthValue(value: unknown, today: string) {
  return typeof value === 'string' &&
    /^(20\d{2}|2100)-(0[1-9]|1[0-2])$/.test(value)
    ? value
    : today.slice(0, 7)
}
export function monthDays(month: string) {
  const [year, m] = month.split('-').map(Number)
  const first = new Date(Date.UTC(year!, m! - 1, 1))
  const count = new Date(Date.UTC(year!, m!, 0)).getUTCDate()
  const offset = (first.getUTCDay() + 6) % 7
  return Array.from({ length: Math.ceil((offset + count) / 7) * 7 }, (_, i) => {
    const date = new Date(Date.UTC(year!, m! - 1, i - offset + 1))
    return {
      date: date.toISOString().slice(0, 10),
      current: i >= offset && i < offset + count
    }
  })
}
export function adjacentMonth(month: string, delta: number) {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y!, m! - 1 + delta, 1)).toISOString().slice(0, 7)
}
