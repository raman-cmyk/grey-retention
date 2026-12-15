import 'server-only'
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
/** One bounded sweep; no generation, recipient expansion or paid AI calls. */
export async function runCampaignAutomation(db: DeliveryDb, tenant?: string) {
  let controls = deliveryDb(db)
    .from('campaign_controls')
    .select('*')
    .in('mode', ['autopilot', 'paused'])
    .order('updated_at')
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
    if (mode.mode === 'paused') {
      const r = await deliveryRpc(db)('reconcile_campaign_pause', {
        t: mode.tenant_id
      })
      if (r.error) blocked++
      else queued += typeof r.data === 'number' ? r.data : 0
      continue
    }
    const [refs, builds] = await Promise.all([
      campaignTable(db)
        .select('*')
        .eq('tenant_id', mode.tenant_id)
        .eq('actor_id', mode.actor_id)
        .eq('state', 'ready')
        .lte('available_at', new Date().toISOString())
        .order('updated_at')
        .limit(5),
      db
        .from('email_builds')
        .select('id,updated_at')
        .eq('tenant_id', mode.tenant_id)
        .eq('created_by', mode.actor_id)
        .eq('state', 'drafted')
        .eq('sample_draft', false)
        .order('created_at', { ascending: false })
        .limit(10)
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
      }
    }
    // The database snapshots the existing checked draft; its delivery worker
    // repeats current brand, offer, audience, overlap and remote-edit checks.
    const existing = await deliveryDb(db)
      .from('build_delivery_jobs')
      .select('build_id,state,started,mode_revision,automation_hold')
      .eq('tenant_id', mode.tenant_id)
    if (existing.error) {
      blocked++
      continue
    }
    const known = new Set(
      (existing.data ?? [])
        .filter(
          (j) =>
            j.automation_hold ||
            (j.started && !['ready', 'blocked'].includes(j.state)) ||
            ['scheduled', 'unknown'].includes(j.state) ||
            (j.mode_revision === mode.revision && j.state !== 'ready')
        )
        .map((j) => j.build_id)
    )
    for (const b of builds.data ?? []) {
      if (Date.now() > deadline) break
      if (known.has(b.id)) continue
      const current = await campaignMode(db, mode.tenant_id)
      if (current.mode !== 'autopilot' || current.revision !== mode.revision)
        break
      const r = await deliveryRpc(db)('queue_build_delivery', {
        t: mode.tenant_id,
        actor: mode.actor_id,
        build: b.id,
        source_updated: b.updated_at,
        auto_revision: mode.revision
      })
      if (r.error) blocked++
      else queued++
    }
  }
  return { queued, blocked }
}
