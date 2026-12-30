import { localDateTime, resolveLocalTime } from '@/lib/local-time'
import 'server-only'
import { z } from 'zod'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import {
  campaignMode,
  deliveryDb,
  deliveryRpc,
  type DeliveryDb
} from './delivery-store'
import { placedAt } from './move-store'
const id = z.uuid()
export const deliveryRequest = z.discriminatedUnion('op', [
  z.object({ op: z.literal('mode') }).strict(),
  z
    .object({
      op: z.literal('setMode'),
      mode: z.enum(['manual', 'autopilot']),
      revision: z.number().int().nonnegative(),
      confirmed: z.literal(true)
    })
    .strict(),
  z.object({ op: z.literal('read'), build: id }).strict(),
  z
    .object({
      op: z.literal('schedule'),
      date: z.iso.date(),
      time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
      build: id,
      confirmed: z.literal(true)
    })
    .strict(),
  z
    .object({
      op: z.enum(['pullback', 'reconcile']),
      id,
      revision: z.number().int().positive(),
      confirmed: z.literal(true)
    })
    .strict()
])
export async function deliveryRequestService(
  raw: unknown,
  ctx: ClientRequestContext,
  db: DeliveryDb,
  deps: {
    service: () => DeliveryDb | null
    kick: (id: string | null) => void
    automate: () => void
  }
) {
  const x = deliveryRequest.parse(raw)
  if (ctx.tenantRole !== 'owner')
    throw new Error('Only the workspace owner manages campaign delivery.')
  const t = ctx.tenantId,
    actor = ctx.userId
  if (x.op === 'mode') return { mode: await campaignMode(db, t) }
  if (x.op === 'setMode') {
    const r = await deliveryRpc(db)('set_campaign_mode', {
      t,
      expected: x.revision,
      choice: x.mode,
      confirmed: true
    })
    if (r.error)
      throw new Error('Campaign mode changed. Refresh and review it again.')
    deps.automate()
    deps.kick(null)
    return { mode: await campaignMode(db, t) }
  }
  if (x.op === 'pullback' || x.op === 'reconcile') {
    const r = await deliveryRpc(db)('change_build_delivery', {
      t,
      target: x.id,
      expected: x.revision,
      action: x.op
    })
    if (r.error)
      throw new Error(
        'The delivery changed. Reopen the current campaign before continuing.'
      )
    deps.kick(x.id)
    return { accepted: true }
  }
  if (!('build' in x)) throw new Error('Invalid delivery operation.')
  const source = await db
    .from('email_builds')
    .select('id,updated_at,state,sample_draft,email')
    .eq('id', x.build)
    .eq('tenant_id', t)
    .eq('created_by', actor)
    .maybeSingle()
  if (source.error || !source.data)
    throw new Error('This campaign is unavailable in your workspace.')
  if (x.op === 'schedule') {
    const service = deps.service()
    if (!service)
      throw new Error(
        'The campaign worker is unavailable. Your draft is saved.'
      )
    const r = await deliveryRpc(service)('queue_build_delivery', {
      t,
      actor,
      build: x.build,
      source_updated: source.data.updated_at,
      override_at: resolveLocalTime(`${x.date}T${x.time}`, ctx.timezone)
    })
    if (r.error || typeof r.data !== 'string')
      throw new Error(
        'The draft, send date or campaign mode needs review before scheduling.'
      )
    deps.kick(r.data)
  }
  const r = await deliveryDb(db)
    .from('build_delivery_jobs')
    .select('id,revision,intent,state,progress,error,send_at')
    .eq('tenant_id', t)
    .eq('actor_id', actor)
    .eq('build_id', x.build)
    .maybeSingle()
  if (r.error) throw new Error('The delivery status could not be read.')
  if (
    x.op === 'read' &&
    r.data &&
    ['queued', 'checking'].includes(r.data.state)
  )
    deps.kick(r.data.id)
  const original = source.data.email as { plannedSendAt?: string } | null
  const instant =
    r.data?.send_at ??
    (await placedAt(db, t, actor, x.build)) ??
    original?.plannedSendAt
  const local = instant ? localDateTime(instant, ctx.timezone) : ''
  return {
    date: local.slice(0, 10),
    time: local.slice(11, 16),
    timezone: ctx.timezone,
    job: r.data,
    ready: source.data.state === 'drafted' && !source.data.sample_draft
  }
}
