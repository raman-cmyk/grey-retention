import 'server-only'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { deliveryDb } from '@/features/campaign-workspace/delivery-store'
import { campaignTable } from '@/features/email-replica/campaign-store'
import { readKlaviyoHistory } from '@/features/onboarding/history/read'
import type { AutopilotItem, ClaimedRun } from './contracts'
import { upcomingCards } from './gather'
import { handChanges, lookAt, lookSchema, type Look } from './hands'
import type { AutopilotDb } from './store'

const columns: string =
  'id,edits,subject:draft->>subject,preview:draft->>preview,audience:checkpoint->setup->audience->>id'
const designRow = z.object({
  id: z.string(),
  subject: z.string().nullish(),
  preview: z.string().nullish(),
  audience: z.string().nullish(),
  edits: z
    .object({
      subject: z.string().nullish(),
      preview: z.string().nullish(),
      audience: z.string().nullish(),
      links: z.array(z.object({ from: z.string(), to: z.string() })).nullish(),
      copy: z.array(z.unknown()).nullish(),
      images: z.array(z.unknown()).nullish(),
      sections: z.array(z.unknown()).nullish()
    })
    .nullish()
})

/**
 * What the owner changed inside his designs. Autopilot fills the same field
 * with the design's own words, so only what differs from those is his.
 */
export async function readEdits(
  db: AutopilotDb,
  tenant: string,
  ids: readonly string[]
) {
  const marks = new Map<string, string>()
  if (!ids.length) return marks
  const { data, error } = await campaignTable(db)
    .select(columns)
    .eq('tenant_id', tenant)
    .in('id', [...ids])
  if (error) throw new Error('autopilot_edits_unreadable')
  for (const row of designRow.array().parse(data)) {
    const e = row.edits
    if (!e) continue
    const his = {
      ...(e.subject && e.subject !== row.subject ? { s: e.subject } : {}),
      ...(e.preview && e.preview !== row.preview ? { p: e.preview } : {}),
      ...(e.audience && row.audience && e.audience !== row.audience
        ? { a: e.audience }
        : {}),
      ...(e.links?.some((l) => l.from !== l.to)
        ? { l: e.links.filter((l) => l.from !== l.to) }
        : {}),
      // Only he fills these: words, pictures and sections of the design.
      ...(e.copy?.length ? { c: e.copy } : {}),
      ...(e.images?.length ? { i: e.images } : {}),
      ...(e.sections?.length ? { b: e.sections } : {})
    }
    if (Object.keys(his).length)
      marks.set(
        row.id,
        createHash('sha256').update(JSON.stringify(his)).digest('hex')
      )
  }
  return marks
}

/** Emails that stand in Klaviyo because he scheduled them, not Autopilot. */
async function readScheduled(
  db: AutopilotDb,
  tenant: string,
  ids: readonly string[]
) {
  const uuids = ids.filter((id) => z.uuid().safeParse(id).success)
  if (!uuids.length) return new Set<string>()
  const [builds, designs] = await Promise.all([
    deliveryDb(db)
      .from('build_delivery_jobs')
      .select('build_id')
      .eq('tenant_id', tenant)
      .in('build_id', uuids)
      .eq('state', 'scheduled')
      .is('mode_revision', null),
    campaignTable(db)
      .select('id')
      .eq('tenant_id', tenant)
      .in('id', uuids)
      .eq('state', 'scheduled')
      .is('checkpoint->autoModeRevision', null)
  ])
  if (builds.error || designs.error)
    throw new Error('autopilot_schedules_unreadable')
  return new Set([
    ...(builds.data ?? []).map((r) => r.build_id),
    ...(designs.data ?? []).map((r) => r.id)
  ])
}

/**
 * The calendar now against the last look. null: it cannot be read for sure,
 * and a campaign that is only unread must never look like one he took out.
 */
export async function readLook(
  db: AutopilotDb,
  run: ClaimedRun,
  items: AutopilotItem[]
) {
  const saved = await readKlaviyoHistory(db, run.tenant_id)
  if (!saved?.live) return null
  const { today, view } = await upcomingCards(
    db,
    {
      tenantId: run.tenant_id,
      userId: run.actor_id,
      timezone: run.timezone
    },
    { worker: true }
  )
  const coming = view.cards.filter((c) => !c.date || c.date >= today)
  const read = lookSchema.safeParse(run.seen)
  const before: Look | null = read.success ? read.data : null
  const look = lookAt({
    run: run.started_at ?? '',
    today,
    cards: coming,
    items,
    edits: await readEdits(
      db,
      run.tenant_id,
      coming.flatMap((c) => c.referenceCampaign ?? [])
    ),
    scheduled: await readScheduled(
      db,
      run.tenant_id,
      items.flatMap((i) =>
        i.card_id && i.answer === 'planned' && (i.day ?? today) >= today
          ? [i.card_id]
          : []
      )
    ),
    offers: new Set(
      saved.history.scheduled.flatMap((e) =>
        e.offer && e.campaignId ? [e.campaignId] : []
      )
    ),
    before
  })
  // Changes an earlier visit could not answer come back, a few times.
  const fresh = handChanges(before, look, today)
  const open = before?.run === look.run ? before.retry : undefined
  const changes = [
    ...fresh,
    ...(open?.changes ?? []).filter(
      (c) =>
        !fresh.some((f) => f.title === c.title) &&
        look.entries.some((e) => e.title === c.title && e.day === c.day)
    )
  ]
  const tries = fresh.length ? 0 : (open?.tries ?? 0)
  const days = new Map(items.map((i) => [i.id, i.day]))
  return {
    today,
    look,
    changes,
    /** Kept by the database only when one of its own could not go yet. */
    retry: tries < 2 ? { tries: tries + 1, changes } : undefined,
    /** Something is on its way in or out of Klaviyo right now. */
    moving: coming.some(
      (c) =>
        c.moving ||
        c.removalPending ||
        ['Pulling back', 'Checking schedule'].includes(c.statusLabel ?? '')
    ),
    /** Campaigns of GROS that stand on another day now. */
    days: look.entries.flatMap((e) =>
      e.own && e.day && days.get(e.own) !== e.day
        ? [{ item: e.own, day: e.day }]
        : []
    )
  }
}
export type Relook = NonNullable<Awaited<ReturnType<typeof readLook>>>
