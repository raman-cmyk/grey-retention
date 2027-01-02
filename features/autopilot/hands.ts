import { z } from 'zod'
import type { CampaignCard } from '@/features/campaign-workspace/contracts'
import { addDays } from '@/features/strategy/pulse'
import type { AutopilotItem } from './contracts'

/**
 * AUTO-RELOOK-001: the owner changes campaigns by hand while Autopilot is on.
 * GROS compares the calendar with what it saw last time, and its own campaigns
 * give way to his. Nothing here reads or writes anything.
 */
const entrySchema = z.object({
  key: z.string(),
  /** The card and its campaign in Klaviyo: either one finds it again. */
  ids: z.array(z.string()),
  title: z.string(),
  day: z.string().nullable(),
  time: z.string().nullable(),
  /** It goes out, or the owner wants that day for it. */
  claims: z.boolean(),
  sent: z.boolean(),
  /** Autopilot's own campaign. */
  own: z.string().nullable(),
  /** The owner made, moved or changed it since Autopilot runs. */
  his: z.boolean(),
  offer: z.boolean(),
  /** Gone or answered for a reason GROS knows: no change by hand. */
  quiet: z.boolean(),
  /** What he changed in the words, the links or who gets it. */
  edit: z.string().nullable()
})
export type Entry = z.infer<typeof entrySchema>
export const changeSchema = z.object({
  kind: z.enum(['added', 'moved', 'removed', 'edited']),
  title: z.string(),
  day: z.string().nullable(),
  from: z.string().nullable()
})
export type HandChange = z.infer<typeof changeSchema>
export const lookSchema = z.object({
  /** When this Autopilot started: another start begins with a new look. */
  run: z.string(),
  /** The last day the calendar was read for. */
  until: z.string(),
  entries: z.array(entrySchema),
  /** His changes GROS could not answer yet: one of its own was busy. */
  retry: z
    .object({ tries: z.number(), changes: z.array(changeSchema) })
    .optional()
})
export type Look = z.infer<typeof lookSchema>

/** What GROS did after the owner's changes, for the chat. */
export const relookSchema = z.object({
  at: z.string(),
  changes: z.array(changeSchema),
  out: z.array(
    z.object({
      title: z.string(),
      day: z.string().nullable(),
      reason: z.string().nullable()
    })
  )
})

const short = (text: string) => Array.from(text).slice(0, 90).join('')
const same = (a: Entry, b: Entry) =>
  a.key === b.key || a.ids.some((id) => b.ids.includes(id))

/** The coming campaigns as they are now, with his marks from the last look. */
export function lookAt(x: {
  run: string
  today: string
  cards: readonly CampaignCard[]
  items: readonly AutopilotItem[]
  /** His own changes inside a design, by its card. */
  edits?: ReadonlyMap<string, string>
  /** Campaigns of GROS that he scheduled himself. */
  scheduled?: ReadonlySet<string>
  /** Campaigns in Klaviyo that speak of an offer. */
  offers?: ReadonlySet<string>
  before: Look | null
}): Look {
  const byCard = new Map(
    x.items.flatMap((i) => (i.card_id ? [[i.card_id, i] as const] : []))
  )
  const entries: Entry[] = x.items
    // Planned, with no email yet.
    .filter(
      (i) => i.answer === 'planned' && !i.card_id && !!i.day && i.day >= x.today
    )
    .map((i) => {
      const plan = i.plan as { time?: string; offer?: string | null } | null
      return {
        key: i.id,
        ids: [i.id],
        title: short(i.title),
        day: i.day,
        time: plan?.time ?? null,
        claims: i.state !== 'failed',
        sent: false,
        quiet: i.state === 'failed',
        own: i.id,
        his: false,
        offer: !!plan?.offer,
        edit: null
      }
    })
  for (const c of x.cards) {
    if (c.channel === 'sms' || (c.date && c.date < x.today)) continue
    // Ideas of the newest plan only: they come and go by themselves.
    if (c.id.startsWith('strategy-')) continue
    const item = byCard.get(c.id)
    const own = item?.answer === 'planned' ? item.id : null
    // Taken out: Klaviyo's last read may still call it scheduled for a while.
    const gone = item?.answer === 'stopped' || item?.answer === 'replaced'
    entries.push({
      key: own ?? c.id,
      ids: [
        ...new Set(
          [own, c.id, c.klaviyoCampaignId].filter((id): id is string => !!id)
        )
      ],
      title: short(c.setupTitle ?? c.title),
      day: c.date,
      time: c.time,
      claims:
        c.state === 'sent' ||
        (c.state === 'scheduled' && !gone) ||
        !!own ||
        item?.answer === 'final',
      sent: c.state === 'sent',
      quiet:
        c.state === 'failed' ||
        item?.answer === 'keep' ||
        item?.answer === 'gros',
      own,
      his: false,
      offer:
        !!c.uses?.offerCode ||
        (!!c.klaviyoCampaignId && !!x.offers?.has(c.klaviyoCampaignId)),
      edit: x.edits?.get(c.id) ?? null
    })
  }
  const last = x.today.slice(0, 7)
  const next = addDays(`${last}-28`, 4).slice(0, 7)
  const look: Look = {
    run: x.run,
    until: addDays(`${addDays(`${next}-28`, 4).slice(0, 7)}-01`, -1),
    entries
  }
  const before = x.before?.run === x.run ? x.before : null
  for (const e of entries)
    if (e.own && e.ids.some((id) => x.scheduled?.has(id))) e.his = true
  if (!before) {
    // What he moved or changed stays his when Autopilot starts again.
    for (const e of entries)
      if (e.own) e.his ||= !!x.before?.entries.some((o) => o.his && same(o, e))
    return look
  }
  for (const e of entries) {
    const old =
      before.entries.find((o) => same(o, e)) ??
      before.entries.find(
        (o) => o.claims && o.title === e.title && o.day === e.day
      )
    const answer = e.ids
      .map((id) => byCard.get(id)?.answer)
      .find((a) => a !== undefined)
    // Skipped, stopped or given back to GROS: it holds no day any more.
    if (answer && !['planned', 'final'].includes(answer)) continue
    e.his ||= old
      ? old.his ||
        // An old draft he gave a new day is one he wants.
        (!!old.day && !!e.day && old.day !== e.day) ||
        (old.claims && !!old.time && !!e.time && old.time !== e.time) ||
        (!!e.edit && e.edit !== old.edit)
      : !e.own && !e.quiet && !e.sent && !!e.day && e.day <= before.until
    if (e.his && e.day) e.claims = true
  }
  return look
}

/** What the owner did by hand between two looks. */
export function handChanges(
  before: Look | null,
  now: Look,
  today: string
): HandChange[] {
  if (!before || before.run !== now.run) return []
  const changes: HandChange[] = []
  const say = (kind: HandChange['kind'], e: Entry, from: string | null) =>
    changes.push({ kind, title: e.title, day: e.day, from })
  const twin = (e: Entry, all: Entry[]) =>
    all.some((o) => o.title === e.title && o.day === e.day && o.claims)
  for (const e of now.entries) {
    if (!e.claims || e.sent || !e.day) continue
    const old = before.entries.find((o) => same(o, e))
    if (!old) {
      if (!e.own && e.day <= before.until && !twin(e, before.entries))
        say('added', e, null)
    } else if (old.day && old.day !== e.day) say('moved', e, old.day)
    else if (e.edit && e.edit !== old.edit) say('edited', e, null)
    else if (!old.claims) {
      if (!e.own) say('added', e, null)
    } else if (old.time && e.time && old.time !== e.time)
      say('moved', e, old.day)
  }
  for (const old of before.entries) {
    if (!old.claims || old.sent || !old.day || old.day <= today) continue
    const e = now.entries.find((o) => same(o, old))
    if (!(e?.claims || e?.sent || e?.quiet) && !twin(old, now.entries))
      say('removed', old, null)
  }
  return changes
}

/** The days that his own campaigns hold, scheduled or not. */
export const hisDays = (look: Look | null) =>
  (look?.entries ?? []).flatMap((e) =>
    e.his && e.claims && e.day ? [e.day] : []
  )

export type Drop = { item: string; reason: string }
const apart = (a: string, b: string) =>
  Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000
/** One that goes out today or tomorrow stays: too late to take it back. */
export const canGive = (e: Entry, today: string) =>
  !!e.own && !e.his && !e.sent && !!e.day && e.day > addDays(today, 1)

/**
 * GROS's own campaigns that can no longer stay where his are: the same day, a
 * week above the store's number, two offers too close. His always stay.
 */
export function giveWay(
  look: Look,
  changes: readonly HandChange[],
  x: {
    today: string
    weekly: number
    offerGap: number
    /** The days of emails sent before today. */
    sent: readonly string[]
  }
): Drop[] {
  const drops: Drop[] = []
  const out = new Set<string>()
  const here = () =>
    look.entries.filter((e) => e.claims && e.day && !out.has(e.key))
  const give = (e: Entry, reason: string) => {
    out.add(e.key)
    drops.push({ item: e.own!, reason })
  }
  const mine = () => here().filter((e) => canGive(e, x.today))
  const placed = changes.filter((c) => c.day && c.kind !== 'removed')
  for (const change of placed) {
    const day = change.day!
    for (const e of mine())
      if (e.day === day) give(e, 'Same day as your campaign')
    if (look.entries.some((e) => e.title === change.title && e.offer))
      for (const e of mine())
        if (e.offer && apart(e.day!, day) < x.offerGap)
          give(e, 'Too close to your offer')
    for (let back = 6; back >= 0; back--) {
      const from = addDays(day, -back)
      const to = addDays(from, 6)
      const inside = (d: string) => d >= from && d <= to
      const count = () =>
        here().filter((e) => inside(e.day!)).length +
        x.sent.filter((d) => d < x.today && inside(d)).length
      while (count() > x.weekly) {
        const next = mine()
          .filter((e) => inside(e.day!))
          .sort((a, b) => apart(a.day!, day) - apart(b.day!, day))[0]
        if (!next) break
        give(next, 'Too many emails that week')
      }
    }
  }
  return drops
}
