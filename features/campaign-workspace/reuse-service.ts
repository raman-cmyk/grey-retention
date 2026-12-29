import 'server-only'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { checkSendWindow } from '@/features/email-replica/campaign-checks'
import { sendInstant } from '@/features/email-replica/campaign-contract'
import { draftCreationEnabled } from '@/features/gros/work-worker'
import { liveSource } from '@/features/klaviyo-push/live'
import { pushMark } from '@/features/klaviyo-push/pusher'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import {
  campaignParts,
  createCampaign,
  createMessage,
  createTemplate,
  findOwnCampaign,
  readDraft,
  templateParts,
  type DraftRead
} from '@/lib/providers/klaviyo/drafts'
import { readWholeAudience } from '@/lib/providers/klaviyo/draft-audience'
import { campaignMode, type DeliveryDb } from './delivery-store'

const kid = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
export const reuseRequest = z.strictObject({
  /** `check` only looks at what became of an earlier `schedule`. */
  op: z.enum(['schedule', 'check']),
  message: kid,
  audience: kid,
  date: z.iso.date(),
  time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  /** The time zone the window showed next to the time. */
  timezone: z.string().max(64),
  confirmed: z.literal(true)
})
export type ReuseAnswer = {
  /** `unknown`: Klaviyo was asked to schedule it and has not confirmed. */
  state: 'scheduled' | 'unknown'
  url: string | null
}

const problems: Partial<Record<KlaviyoError['kind'], string>> = {
  bad_key: 'Reconnect Klaviyo, then try again.',
  missing_scope:
    'Your Klaviyo key cannot create campaigns. Reconnect Klaviyo in Settings.',
  rate_limited:
    'Klaviyo is busy. Nothing was scheduled. Try again in a minute.',
  unavailable:
    'Klaviyo did not answer. Nothing was scheduled. Try again in a minute.',
  write_locked: 'Sending to Klaviyo is switched off. Nothing was scheduled.'
}
/** Every KlaviyoError that reaches here came before a schedule was asked. */
export const reuseProblem = (error: unknown) =>
  error instanceof KlaviyoError
    ? (problems[error.kind] ??
      'Klaviyo did not accept this campaign. Nothing was scheduled.')
    : error instanceof z.ZodError
      ? 'Check the date, time and segment.'
      : error instanceof Error
        ? error.message
        : 'This campaign could not be scheduled.'

/** The lists and segments a campaign went to. Throws when Klaviyo did not say. */
export async function sentTo(client: KlaviyoClient, campaign: string) {
  return (await readWholeAudience(client, kid.parse(campaign))).included
}

/**
 * The same choice always has the same mark, so a reload, a second tab or a
 * repeated click finds the campaign an earlier try made.
 */
const choiceKey = (...parts: string[]) =>
  createHash('sha256')
    .update(JSON.stringify(parts))
    .digest('hex')
    .slice(0, 32)
    .replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12})$/, '$1-$2-4$3-8$4-$5')
const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && a.every((x) => b.includes(x))

const shortDay = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  })
const wizard = (campaignId: string) =>
  `https://www.klaviyo.com/campaign/${encodeURIComponent(campaignId)}/wizard`
const scheduledAt = (draft: DraftRead | null, at: string) =>
  draft?.status === 'scheduled' &&
  Date.parse(draft.sendTime ?? '') === Date.parse(at)

/**
 * CAMP-REUSE-001: a sent email, sent again as it is. Its HTML, subject,
 * preview text, sender and left-out segments are copied from Klaviyo into a
 * new campaign for the day and segment the owner chose, which is scheduled
 * and read back. No AI, no editing. The original is only read.
 */
export async function reuseCampaign(
  ...args: Parameters<typeof reuse>
): Promise<ReuseAnswer> {
  try {
    return await reuse(...args)
  } catch (error) {
    // A check follows a schedule that may have worked: never say it did not.
    if (
      error instanceof KlaviyoError &&
      (args[0] as { op?: unknown } | null)?.op === 'check'
    )
      return { state: 'unknown', url: null }
    throw error
  }
}

async function reuse(
  raw: unknown,
  ctx: ClientRequestContext,
  db: DeliveryDb,
  deps: {
    connect?: (tenant: string) => Promise<KlaviyoClient | null>
    window?: typeof checkSendWindow
    enabled?: () => boolean
    wait?: (ms: number) => Promise<void>
  } = {}
): Promise<ReuseAnswer> {
  const x = reuseRequest.parse(raw)
  if (ctx.tenantRole !== 'owner')
    throw new Error('Only the workspace owner can schedule campaigns.')
  if (x.timezone !== ctx.timezone)
    throw new Error(
      'Your time zone changed. Reload this page, then choose the time again.'
    )
  const wait =
    deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const allowed = async () => {
    if (!(deps.enabled ?? draftCreationEnabled)())
      throw new Error(
        'Sending to Klaviyo is switched off. Nothing was scheduled.'
      )
    if ((await campaignMode(db, ctx.tenantId)).mode === 'paused')
      throw new Error('Campaigns are paused. Switch to Manual, then try again.')
  }
  const at = sendInstant(
    {
      subject: 'Use again',
      preview: '',
      links: [],
      date: x.date,
      time: x.time,
      audience: x.audience
    },
    ctx.timezone,
    Date.now(),
    x.op === 'check' ? -Infinity : undefined
  )
  if (x.op === 'schedule') await allowed()
  const client = await (deps.connect ?? liveSource(db).client)(ctx.tenantId)
  if (!client) throw new Error('Reconnect Klaviyo, then try again.')

  const source = await readDraft(client, x.message)
  const email = source?.variations[0]
  if (source?.status !== 'sent' || !email)
    throw new Error('This sent email is no longer in Klaviyo.')
  const original = await campaignParts(client, source.campaignId)
  const mark = pushMark(choiceKey(ctx.tenantId, x.message, x.audience, at))
  const name = `${(original?.name ?? email.subject ?? 'Campaign').slice(0, 100)} · ${shortDay(x.date)}`

  const findOwn = async () => {
    const found = await findOwnCampaign(client, {
      name,
      description: mark,
      since: new Date(Date.now() - 24 * 3_600_000)
    })
    if (found === 'ambiguous')
      throw new Error(
        'Klaviyo has more than one copy of this campaign. Check it in Klaviyo.'
      )
    return found
  }
  let campaignId = await findOwn()
  let parts = campaignId ? await campaignParts(client, campaignId) : null
  let messageId = parts?.messageIds[0] ?? null
  const existing = messageId ? await readDraft(client, messageId) : null
  if (campaignId && scheduledAt(existing, at))
    return { state: 'scheduled', url: wizard(campaignId) }
  if (x.op === 'check')
    return { state: 'unknown', url: campaignId ? wizard(campaignId) : null }
  if (existing && existing.status !== 'draft')
    throw new Error('This campaign was changed in Klaviyo. Check it there.')

  const dayIsFree = () =>
    (deps.window ?? checkSendWindow)(
      db,
      ctx.tenantId,
      ctx.timezone,
      at,
      x.audience,
      messageId ?? undefined
    )
  await dayIsFree()
  // Throws when Klaviyo does not say who the sent email left out.
  const excluded = (
    await readWholeAudience(client, source.campaignId)
  ).excluded.filter((id) => id !== x.audience)
  if (!messageId) {
    const content = email.templateId
      ? await templateParts(client, email.templateId)
      : null
    if (!content?.html.trim())
      throw new Error('This sent email is no longer in Klaviyo.')
    if (!campaignId)
      campaignId = await createCampaign(client, {
        name,
        description: mark,
        audienceId: x.audience,
        excluded,
        timezone: ctx.timezone
      })
    parts ??= await campaignParts(client, campaignId)
    if (!parts?.audienceRef)
      throw new KlaviyoError('unavailable', { endpoint: '/api/campaigns/' })
    const templateId = await createTemplate(
      client,
      name,
      content.html,
      content.text ?? undefined
    )
    messageId = (
      await createMessage(client, {
        campaignId,
        audienceRef: parts.audienceRef,
        name,
        variations: [
          {
            name: 'Email',
            subject: email.subject ?? '',
            preview: email.preview ?? '',
            templateId,
            ...(email.sender ? { sender: email.sender } : {})
          }
        ]
      })
    ).messageId
  }
  if (!client.scheduleMessage)
    throw new Error('Scheduling is unavailable for this Klaviyo connection.')
  // Klaviyo may have changed, or another tab may have been faster.
  const [copy, people] = await Promise.all([
    readDraft(client, messageId),
    readWholeAudience(client, campaignId!)
  ])
  const made = copy?.variations[0]
  if (
    copy?.status !== 'draft' ||
    copy.variations.length !== 1 ||
    (made?.subject ?? '') !== (email.subject ?? '') ||
    (made?.preview ?? '') !== (email.preview ?? '') ||
    !sameSet(people.included, [x.audience]) ||
    !sameSet(people.excluded, excluded)
  )
    throw new Error(
      'The copy of this email was changed in Klaviyo. Nothing was scheduled. Check it there.'
    )
  const mine = await findOwn()
  if (mine && mine !== campaignId)
    throw new Error(
      'This email is already being scheduled in another window. Check it in Klaviyo.'
    )
  await dayIsFree()
  // He may have paused campaigns while the copy was being made.
  await allowed()
  try {
    await client.scheduleMessage(messageId, at)
  } catch (error) {
    // Only an answer that may have come after Klaviyo did it is unknown.
    if (
      !(error instanceof KlaviyoError) ||
      !['unavailable', 'invalid_response'].includes(error.kind)
    )
      throw error
  }
  // From here on it may be scheduled: never an error that says it is not.
  for (let tries = 0; tries < 4; tries++) {
    const now = await readDraft(client, messageId).catch(() => null)
    if (scheduledAt(now, at))
      return { state: 'scheduled', url: wizard(campaignId!) }
    await wait(2000)
  }
  return { state: 'unknown', url: wizard(campaignId!) }
}
