import 'server-only'
import { z } from 'zod'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { draftCreationEnabled } from '@/features/gros/work-worker'
import { liveSource } from '@/features/klaviyo-push/live'
import {
  checkCampaignContent,
  checkSendWindow
} from '@/features/email-replica/campaign-checks'
import type { CampaignEdits } from '@/features/email-replica/campaign-contract'
import {
  campaignRpc,
  ownReferenceCampaign
} from '@/features/email-replica/campaign-store'
import { KlaviyoError } from '@/lib/providers/klaviyo/client'
import { campaignParts, readDraft } from '@/lib/providers/klaviyo/drafts'
import { localDateTime, resolveLocalTime } from '@/lib/local-time'
import type { CampaignCard } from './contracts'
import { buildDeliveryPreflight } from './delivery-preflight'
import {
  campaignMode,
  deliveryDb,
  deliveryJobSchema,
  type DeliveryDb
} from './delivery-store'
import { moveRpc } from './move-store'
import { setupReference } from './setup-reference'

export const moveRequest = z.strictObject({
  id: z.string().min(1).max(120),
  /** The day the card is on now: the month it is read from. */
  from: z.iso.date(),
  date: z.iso.date(),
  /** He saw that a scheduled campaign also moves in Klaviyo. */
  confirmed: z.boolean().optional()
})
export type MoveAnswer =
  { state: 'placed' } | { state: 'moving'; move: string } | { state: 'confirm' }

const changed = 'This campaign changed. Reload the page, then try again.'
const occupied =
  'Another campaign already sends on that date. Choose a free day.'

/**
 * CAMP-MOVE-001: the owner puts a campaign on another day, at the same time
 * of day. One that Klaviyo has scheduled is checked for the new day first
 * (offer, free day, weekly limit), so a refusal leaves it exactly as it is.
 */
export async function moveCampaign(
  raw: unknown,
  ctx: ClientRequestContext,
  db: DeliveryDb,
  service: DeliveryDb | null,
  options: {
    card: (month: string, id: string) => Promise<CampaignCard | undefined>
    today: string
    connect?: ReturnType<typeof liveSource>['client']
    enabled?: () => boolean
  }
): Promise<MoveAnswer> {
  const x = moveRequest.parse(raw)
  if (ctx.tenantRole !== 'owner')
    throw new Error('Only the workspace owner can move campaigns.')
  if (x.date < options.today) throw new Error('Choose today or a later day.')
  const card = await options.card(x.from.slice(0, 7), x.id)
  if (!card) throw new Error(changed)
  if (!card.move)
    throw new Error(
      card.state === 'sent'
        ? 'This campaign was already sent.'
        : 'This campaign cannot be moved right now.'
    )
  const { kind, live } = card.move
  if (card.date === x.date) throw new Error('It is already on that day.')
  if (live && !x.confirmed) return { state: 'confirm' }

  const onDay = (time: string) => {
    const instant = resolveLocalTime(`${x.date}T${time}`, ctx.timezone)!
    if (Date.parse(instant) < Date.now() + 15 * 60000)
      throw new Error(
        `${time} is too close or has passed on that day. Choose a later day.`
      )
    return instant
  }
  let at = kind === 'plan' ? null : onDay(card.time ?? '10:00')

  if (!live) {
    if (kind === 'reference') {
      const row = await ownReferenceCampaign(
        db,
        ctx.tenantId,
        ctx.userId,
        card.id
      )
      if (row.state !== 'ready' || !row.draft) throw new Error(changed)
      const setup = setupReference(row.checkpoint)
      const edits: CampaignEdits = {
        ...(row.edits ?? {
          subject: row.draft.subject,
          preview: row.draft.preview,
          links: row.draft.links.map((url) => ({ from: url, to: url })),
          time: setup?.time ?? '10:00',
          audience: setup?.audience.id ?? ''
        }),
        date: x.date
      }
      delete edits.occurrence
      const saved = await campaignRpc(db)('edit_reference_campaign', {
        t: ctx.tenantId,
        campaign: row.id,
        expected: row.revision,
        input: edits
      })
      if (saved.error) throw new Error(changed)
      return { state: 'placed' }
    }
    const placed = await moveRpc(db)('place_campaign', {
      t: ctx.tenantId,
      card: card.id,
      source_kind: kind,
      new_day: x.date,
      instant: at ?? undefined
    })
    if (placed.error) throw new Error(changed)
    return { state: 'placed' }
  }

  const nothing = 'Nothing was moved.'
  if (!service || !(options.enabled ?? draftCreationEnabled)())
    throw new Error(`Changes in Klaviyo are switched off. ${nothing}`)
  if ((await campaignMode(db, ctx.tenantId)).mode === 'paused')
    throw new Error('Campaigns are stopped. Choose Manual, then try again.')
  const client = await (options.connect ?? liveSource(service).client)(
    ctx.tenantId
  )
  if (!client) throw new Error('Reconnect Klaviyo, then try again.')

  let message = card.klaviyoMessageId ?? null
  let offer: () => Promise<unknown> = async () => undefined
  if (kind === 'reference') {
    const row = await ownReferenceCampaign(
      db,
      ctx.tenantId,
      ctx.userId,
      card.id
    )
    if (row.state !== 'scheduled' || !row.edits) throw new Error(changed)
    message =
      (row.checkpoint.delivery as { messageId?: string } | undefined)
        ?.messageId ?? null
    const edits: CampaignEdits = { ...row.edits, date: x.date }
    delete edits.occurrence
    // The offer and the products must still hold on the new day.
    offer = () => checkCampaignContent(service, { ...row, edits })
  } else if (kind === 'build') {
    const read = await deliveryDb(db)
      .from('build_delivery_jobs')
      .select('*')
      .eq('tenant_id', ctx.tenantId)
      .eq('actor_id', ctx.userId)
      .eq('build_id', card.id)
      .maybeSingle()
    const job = deliveryJobSchema.safeParse(read.data)
    if (!job.success || job.data.state !== 'scheduled') throw new Error(changed)
    message = job.data.message_id
    offer = () =>
      buildDeliveryPreflight(
        service,
        { ...job.data, send_at: at! },
        client,
        true
      )
  }
  if (!message) throw new Error(changed)
  const remote = await readDraft(client, message)
  if (remote?.status !== 'scheduled' || !remote.sendTime)
    throw new Error(
      `Klaviyo no longer has this campaign scheduled. ${nothing} Reload the page.`
    )
  // GROS schedules one fixed time. Other ways of sending would be lost.
  if (
    kind === 'provider'
      ? remote.sendStrategy !== 'static'
      : remote.sendStrategy !== null && remote.sendStrategy !== 'static'
  )
    throw new Error(
      `Klaviyo sends this campaign at a different time per person. Change its day in Klaviyo. ${nothing}`
    )
  if (Date.parse(remote.sendTime) < Date.now() + 10 * 60000)
    throw new Error('This campaign goes out in a few minutes. It stays there.')
  if (kind === 'provider') {
    const parts = await campaignParts(client, remote.campaignId)
    if (parts?.messageIds.length !== 1)
      throw new Error(
        `This campaign has more than one message. Change its day in Klaviyo. ${nothing}`
      )
    // Its time may have changed in Klaviyo since the calendar was read.
    at = onDay(localDateTime(remote.sendTime, ctx.timezone).slice(11, 16))
    if (Date.parse(at) === Date.parse(remote.sendTime))
      throw new Error('It is already on that day.')
  }
  // The build's own check already looks at the free day and the limit.
  if (kind !== 'build')
    await checkSendWindow(
      service,
      ctx.tenantId,
      ctx.timezone,
      at!,
      null,
      message
    )
  await offer()
  const begun = await moveRpc(service)('begin_campaign_move', {
    t: ctx.tenantId,
    actor: ctx.userId,
    card: card.id,
    source_kind: kind,
    remote_campaign: remote.campaignId,
    remote_message: message,
    from_time: remote.sendTime,
    to_time: at!
  })
  if (begun.error || typeof begun.data !== 'string')
    throw new Error(begun.error?.code === '23514' ? occupied : changed)
  return { state: 'moving', move: begun.data }
}

export const moveProblem = (error: unknown) =>
  error instanceof KlaviyoError
    ? 'Klaviyo did not answer. Nothing was moved. Try again in a minute.'
    : error instanceof z.ZodError
      ? 'Choose the campaign and the day again.'
      : error instanceof Error
        ? error.message
        : 'This campaign could not be moved.'
