import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { within } from '@/features/journey/live-edit/facts'
import { offerLabel } from '@/features/popups/content'
import {
  asBrandPopup,
  readWorkerPopup,
  untyped,
  type BrandPopup
} from '@/features/popups/data'
import { whenWords, whereWords } from '@/features/popups/details-words'
import {
  areaName,
  cut,
  signUps,
  stateWords
} from '@/features/popups/fact-words'
import {
  keptFormStats,
  readFormStats,
  type FormStats
} from '@/features/popups/form-stats'
import { liveKlaviyoClient } from '@/features/popups/lists'
import type { KlaviyoClient } from '@/lib/providers/klaviyo/client'
import type { Database } from '@/lib/supabase/database.types'
import { maxChars, today, type StoreReader } from './store-reads'

/**
 * GROS-SMART-007: the store's popups for Ask GROS: on or off, who saw them,
 * who signed up, what GROS tests and what needs the owner. Every member sees
 * this on the Popups page. The popup tables are closed to the worker, so the
 * counts come from the service-only commands the monitor uses; each names the
 * workspace. Read only, and never a visitor or an email address.
 */
type Db = SupabaseClient<Database>
/** This many get their numbers; the rest are only counted. */
const mostRead = 10
const klaviyoMs = 12_000
const day = 86_400_000
/** The commands count at most this far back. */
const windowMs = 30 * day

type Listed = { id: string; status: string }
type Signals = {
  publishedAt?: string | null
  viewsDay?: number
  viewsWeek?: number
  everSeen?: boolean
  viewsRevision?: number
  signupsRevision?: number
  storeSeenAt?: string | null
}
type Test = {
  popup_id: string
  area: string
  status: string
  summary: string | null
  started_at: string
  ended_at: string | null
}

const unknown = 'could not be read now: unknown, not zero'
const orNull = <T>(work: PromiseLike<{ data: unknown; error: unknown }>) =>
  Promise.resolve(work).then(
    (r) => (r.error ? null : (r.data as T)),
    () => null
  )

export async function readPopupResults(
  db: Db,
  { tenant, timezone }: Pick<StoreReader, 'tenant' | 'timezone'>,
  options: { client?: KlaviyoClient; now?: number } = {}
) {
  const now = options.now ?? Date.now()
  const date = (at: string | number) =>
    today(timezone, typeof at === 'number' ? at : Date.parse(at))
  const listed = await untyped(db).rpc('need_popup_facts', {
    t: tenant,
    key_since: null
  })
  const all = (listed.data as { popups?: unknown } | null)?.popups
  if (listed.error || !Array.isArray(all)) throw new Error('popups_unavailable')
  const ids = all as Listed[]
  if (!ids.length)
    return {
      popups: [],
      read_at: new Date(now).toISOString(),
      note: 'No popup is in use in this app. Archived ones are left out here, so never say that he never made one. A signup form he made in Klaviyo itself is in forms.'
    }
  const some = ids.slice(0, mostRead).map((p) => p.id)
  const [rows, signals, tests, alerts] = await Promise.all([
    Promise.all(
      some.map((id) =>
        readWorkerPopup(db, tenant, id).then(
          (found) => (found ? asBrandPopup(found.popup) : null),
          () => null
        )
      )
    ),
    Promise.all(
      some.map((popup) =>
        orNull<Signals>(
          untyped(db).rpc('popup_monitor_signals', { t: tenant, popup })
        )
      )
    ),
    orNull<Test[]>(
      untyped(db)
        .from('popup_tests')
        .select('popup_id,area,status,summary,started_at,ended_at')
        .eq('tenant_id', tenant)
        .in('popup_id', some)
        .order('started_at', { ascending: false })
        .limit(100)
    ),
    orNull<{ popup_id: string; message: string }[]>(
      untyped(db)
        .from('popup_alerts')
        .select('popup_id,message')
        .eq('tenant_id', tenant)
        .eq('open', true)
        .in('popup_id', some)
        .order('created_at', { ascending: false })
        .limit(50)
    )
  ])
  const forms = await formNumbers(
    db,
    tenant,
    rows.flatMap((p) => p?.klaviyo.formId ?? []),
    options.client
  )
  const popups = rows.flatMap((popup, i) =>
    popup
      ? [
          {
            id: popup.id,
            name: cut(popup.name, 90),
            open: `/popups/${popup.id}`,
            state: stateWords(popup),
            ...whatItShows(popup),
            ...resultsOf(popup, signals[i] ?? null, forms, now, date),
            ...needs(
              alerts?.filter((a) => a.popup_id === popup.id) ?? null,
              popup
            ),
            ...testsOf(
              tests?.filter((t) => t.popup_id === popup.id) ?? null,
              date
            )
          }
        ]
      : []
  )
  const unread = some.length - popups.length
  // The GROS line in the theme: without it no popup of ours can show. Only
  // told when a live one was not seen today; a popup with a line of its own,
  // or shown by Klaviyo, does not need it. The store is only heard from while
  // a popup is on, so the first day says nothing about the line.
  const at = signals.findIndex((s, i) => {
    const p = rows[i]
    return (
      s &&
      p?.status === 'published' &&
      !p.klaviyo.formId &&
      !Number(s.viewsDay) &&
      now - Date.parse(p.publishedAt ?? '') >= day
    )
  })
  const unseen = signals[at]
  const line = unseen?.storeSeenAt
    ? date(unseen.storeSeenAt)
    : unseen && !unseen.everSeen
      ? 'never'
      : null
  const report = {
    popups,
    ...(unread ? { popups_not_read: unread } : {}),
    ...(line
      ? {
          website_last_loaded_gros: line,
          line_for_his_theme: {
            name: 'the GROS line',
            open: `/popups/${some[at]}/ready?line=1`
          }
        }
      : {}),
    read_at: new Date(now).toISOString(),
    note: 'new_emails and saw_it are only of the period that is named. The total of all time and what visitors answered are on the page of the popup. Archived popups are left out.'
  }
  let left = ids.length - some.length
  while (popups.length > 1 && JSON.stringify(report).length > maxChars - 40) {
    popups.pop()
    left++
  }
  return left ? { ...report, popups_left_out: left } : report
}

/** What a visitor sees; a changed draft is not what they see. */
function whatItShows(popup: BrandPopup) {
  if (
    popup.publishedRevision != null &&
    popup.revision !== popup.publishedRevision
  )
    return {}
  const { content } = popup
  const heading = content.values.heading?.trim()
  return {
    ...(heading ? { headline: cut(heading, 120) } : {}),
    offer: offerLabel(content.offer) ?? 'none',
    shows: `${whereWords(content)}. ${whenWords(content)}.`,
    ...(content.questions.length
      ? { asks: content.questions.map((q) => cut(q.text, 80)) }
      : {}),
    ...(content.list ? { emails_go_to: cut(content.list.name, 80) } : {})
  }
}

function resultsOf(
  popup: BrandPopup,
  s: Signals | null,
  forms: Map<string, FormStats> | null,
  now: number,
  date: (at: number) => string
) {
  // Never on the store: there is nothing to count.
  if (!popup.publishedAt) return {}
  const form = popup.klaviyo.formId
  const reported = form ? forms?.get(form) : null
  if (reported)
    return {
      results: {
        period: 'last 30 days, counted by Klaviyo',
        ...signUps(reported.views, reported.submissions)
      }
    }
  const views = Number(s?.viewsRevision ?? 0)
  const submissions = Number(s?.signupsRevision ?? 0)
  // Klaviyo shows this one and did not answer: our own zero says nothing.
  if (!s || (form && !views && !submissions)) return { results: unknown }
  const liveFrom = Date.parse(popup.publishedAt)
  const off = popup.status !== 'published'
  // It may have been off all these days: this is not "nobody signed up".
  if (off && !views && !submissions && now - liveFrom > windowMs)
    return {
      results:
        'nothing counted in the last 30 days, and it is off now. What it collected before is on its page: never say that it collected nothing.'
    }
  return {
    results: {
      period: `since ${date(Math.max(liveFrom, now - windowMs))}${off ? ', until it was turned off' : ''}, only the version that went live last`,
      ...signUps(views, submissions)
    },
    // Every version counts here, so a new version does not look like a stop.
    // On for less than a day: no visitor yet says nothing.
    ...(popup.status === 'published' && (s.viewsDay || now - liveFrom >= day)
      ? {
          visitors_last_24_hours: Number(s.viewsDay ?? 0),
          visitors_the_7_days_before: Number(s.viewsWeek ?? 0)
        }
      : {})
  }
}

function needs(
  alerts: { message: string }[] | null,
  popup: BrandPopup
): Record<string, unknown> {
  if (!alerts)
    return popup.status === 'draft' ? {} : { needs_attention: unknown }
  return alerts.length
    ? { needs_attention: alerts.slice(0, 3).map((a) => cut(a.message, 300)) }
    : {}
}

function testsOf(tests: Test[] | null, date: (at: string) => string) {
  if (!tests) return { tests: unknown }
  if (!tests.length) return {}
  const running = tests.find((t) => t.status === 'running')
  // A better offer is only an answer: the owner chooses, GROS keeps nothing.
  const won = tests
    .filter((t) => t.status === 'won' && t.area !== 'offer')
    .slice(0, 3)
  const offers = tests
    .filter((t) => t.area === 'offer' && t.status !== 'running')
    .slice(0, 3)
  return {
    ...(running
      ? {
          testing_now: {
            what: areaName(running.area),
            change: cut(running.summary ?? '', 160),
            since: date(running.started_at)
          }
        }
      : {}),
    ...(won.length
      ? {
          tests_won: won.map((t) => ({
            what: areaName(t.area),
            change: cut(t.summary ?? '', 160),
            ended: t.ended_at ? date(t.ended_at) : null
          }))
        }
      : {}),
    ...(offers.length
      ? {
          offers_tested: offers.map((t) => ({
            what: cut(t.summary ?? '', 200),
            result:
              t.status === 'won'
                ? 'the first one named got more sign-ups; the popup keeps its offer until he changes it'
                : t.status === 'lost'
                  ? 'the first one named did not do better'
                  : 'stopped without an answer',
            ended: t.ended_at ? date(t.ended_at) : null
          }))
        }
      : {})
  }
}

/** Klaviyo's numbers for the popups that live there; null when it is silent. */
async function formNumbers(
  db: Db,
  tenant: string,
  ids: string[],
  client?: KlaviyoClient
) {
  if (!ids.length) return null
  return within(
    klaviyoMs,
    keptFormStats(tenant, ids, async (asked) => {
      const live = client
        ? { client }
        : await liveKlaviyoClient(
            db,
            tenant,
            process.env,
            klaviyoMs - 2_000,
            'worker'
          )
      return 'client' in live ? readFormStats(live.client, asked) : new Map()
    }).catch(() => null)
  )
}
