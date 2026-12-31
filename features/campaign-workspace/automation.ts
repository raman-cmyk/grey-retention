import 'server-only'
import { z } from 'zod'
import {
  referenceCampaignSchema,
  sendInstant
} from '@/features/email-replica/campaign-contract'
import { campaignTable } from '@/features/email-replica/campaign-store'
import { schedulePreflight } from '@/features/email-replica/campaign-checks'
import { setupReference } from './setup-reference'
import {
  campaignMode,
  deliveryDb,
  deliveryRpc,
  type DeliveryDb
} from './delivery-store'
import { autopilotRpc } from '@/features/autopilot/store'
import { placedAt } from './move-store'
/** One bounded sweep; no generation, recipient expansion or paid AI calls. */
export async function runCampaignAutomation(db: DeliveryDb, tenant?: string) {
  let controls = deliveryDb(db)
    .from('campaign_controls')
    .select('*')
    .in('mode', ['autopilot', 'paused'])
    .order('swept_at')
    .limit(100)
  if (tenant) controls = controls.eq('tenant_id', tenant)
  const modes = await controls
  if (modes.error)
    throw new Error('Campaign automation settings could not be read.')
  const deadline = Date.now() + 55000
  let queued = 0,
    blocked = 0
  for (const mode of modes.data ?? []) {
    if (Date.now() > deadline) break
    const rotated = await deliveryRpc(db)('touch_campaign_automation', {
      t: mode.tenant_id,
      expected: mode.revision
    })
    if (rotated.error) {
      blocked++
      continue
    }
    if (mode.mode === 'paused') {
      const r = await deliveryRpc(db)('reconcile_campaign_pause', {
        t: mode.tenant_id
      })
      if (r.error) blocked++
      else queued += typeof r.data === 'number' ? r.data : 0
      continue
    }
    // AUTOPILOT-001: only what the owner called final, or Autopilot planned.
    const allowed = await autopilotRpc(db)('autopilot_ready_cards', {
      t: mode.tenant_id,
      actor: mode.actor_id
    })
    const ready = z.array(z.uuid()).safeParse(allowed.data)
    if (allowed.error || !ready.success) {
      blocked++
      continue
    }
    const [refs, builds] = await Promise.all([
      campaignTable(db)
        .select('*')
        .in('id', ready.data)
        .eq('tenant_id', mode.tenant_id)
        .eq('actor_id', mode.actor_id)
        .eq('state', 'ready')
        .not('checkpoint->setup', 'is', null)
        .not('draft', 'is', null)
        .or(
          'checkpoint->>autopilotHold.is.null,checkpoint->>autopilotHold.neq.true'
        )
        .lte('available_at', new Date().toISOString())
        .order('updated_at')
        .limit(5),
      deliveryRpc(db)('auto_build_candidates', {
        t: mode.tenant_id,
        actor: mode.actor_id,
        mode_revision: mode.revision
      })
    ])
    if (refs.error || builds.error) {
      blocked++
      continue
    }
    for (const raw of refs.data ?? []) {
      if (Date.now() + 25000 > deadline) break
      const read = referenceCampaignSchema.safeParse(raw)
      if (
        !read.success ||
        read.data.checkpoint.autopilotHold === true ||
        !setupReference(read.data.checkpoint) ||
        !read.data.draft
      )
        continue
      const row = read.data,
        setup = setupReference(row.checkpoint)!
      const edits = row.edits ?? {
        subject: row.draft!.subject,
        preview: row.draft!.preview,
        links: row.draft!.links.map((url) => ({ from: url, to: url })),
        date: setup.date,
        time: setup.time,
        audience: setup.audience.id,
        ...(setup.occurrence ? { occurrence: setup.occurrence } : {})
      }
      try {
        const at = sendInstant(edits, row.timezone)
        await schedulePreflight(db, { ...row, edits, send_at: at })
        const r = await deliveryRpc(db)('queue_auto_reference', {
          t: mode.tenant_id,
          actor: mode.actor_id,
          campaign: row.id,
          expected: row.revision,
          mode_revision: mode.revision,
          input: edits,
          instant: at
        })
        if (r.error)
          throw new Error('Autopilot changed or the send date is occupied.')
        queued++
      } catch {
        blocked++
        await deliveryRpc(db)('defer_auto_reference', {
          t: mode.tenant_id,
          campaign: row.id,
          expected: row.revision
        })
      }
    }
    // The database snapshots the existing checked draft; its delivery worker
    // repeats current brand, offer, audience, overlap and remote-edit checks.
    const candidates = z
      .array(z.object({ id: z.uuid(), updated_at: z.string() }))
      .safeParse(builds.data)
    if (!candidates.success) {
      blocked++
      continue
    }
    for (const b of candidates.data) {
      if (Date.now() > deadline) break
      const current = await campaignMode(db, mode.tenant_id)
      if (current.mode !== 'autopilot' || current.revision !== mode.revision)
        break
      const r = await deliveryRpc(db)('queue_build_delivery', {
        t: mode.tenant_id,
        actor: mode.actor_id,
        build: b.id,
        source_updated: b.updated_at,
        auto_revision: mode.revision,
        // The day the owner moved it to on the calendar.
        override_at:
          (await placedAt(db, mode.tenant_id, mode.actor_id, b.id)) ?? undefined
      })
      if (r.error) {
        blocked++
        await deliveryRpc(db)('defer_auto_build', {
          t: mode.tenant_id,
          build: b.id,
          expected: b.updated_at
        })
      } else queued++
    }
  }
  return { queued, blocked }
}
