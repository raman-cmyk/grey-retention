import 'server-only'
import { greetedAsLive } from './visitors'
import { logger } from '@/lib/logger'
import { publishPayload } from './build'
import { parseContent, sendsCodeByEmail, type PopupContent } from './content'
import {
  approvedCodesOrNull,
  listLivePopups,
  readPhotoCandidates,
  readWorkerPopup,
  untyped,
  type WorkerPopup
} from './data'
import type { Db } from './lists'
import { approvedOfferIds } from './offer-pick'
import {
  imageSlotOf,
  knownBadPhoto,
  refreshPhoto,
  uncheckedImage
} from './photo-pick'
import type { WelcomeCheck } from './welcome-server'

/**
 * POP-AUTO-104: live monitoring. Each scheduled run looks at every live
 * popup and, when something is wrong, tells the store's team (a notice in
 * GROS) and takes the safe action. Pure rules (`monitorPlan`) and a runner
 * that carries them out through service-only database commands, each of
 * which checks the state again (a repeated run changes nothing twice). An
 * alert says what GROS did only when the database confirms it was done; a
 * read that fails changes nothing that run.
 */

export type AlertKind =
  'not_showing' | 'no_signups' | 'offer_ended' | 'welcome_off' | 'photo_text'
export type AlertAction =
  'none' | 'test_stopped' | 'reverted' | 'paused' | 'code_on_screen'
/** The safe actions a plan may ask for. */
export type SafeAction = 'pause' | 'stopTest' | 'revert' | 'codeOnScreen'

export type Signals = {
  publishedAt: string | null
  /** Views in the last 24 hours, the 24 before, and the week before. */
  viewsDay: number
  viewsPrevDay: number
  viewsWeek: number
  /** The popup was ever seen on the store. */
  everSeen: boolean
  /** Views and sign-ups of the version live now (its last 30 days). */
  viewsRevision: number
  signupsRevision: number
  /** When the store's website last loaded the GROS line. */
  storeSeenAt: string | null
}

/** No views this long after going live: the popup may not be showing. */
export const quietHours = 24
/** A store with at least this many views a day normally is not "low traffic". */
export const normalDailyViews = 5
/** This many views of the live version with no sign-up: something is wrong. */
export const noSignupViews = 300

export type MonitorInput = {
  name: string
  signals: Signals
  /** ok / ended (no longer approved) / none (no code) / unknown (not read). */
  offer: 'ok' | 'ended' | 'none' | 'unknown'
  code: string | null
  /** GROS's welcome email for the live code (`none`: not GROS's, or not read). */
  welcome: WelcomeCheck
  /** The live popup sends its code by email (not on screen). */
  emailDelivery: boolean
  testRunning: boolean
  /** The live version is a change GROS made (a won test). */
  grosChange: boolean
}

type Words = { action: AlertAction; message: string }
export type PlannedAlert = {
  kind: AlertKind
  /** The safe action this alert reports; null when it asks for none. */
  needs: SafeAction | null
  /** What the owner reads when it was done, and when it was not. */
  done: Words
  notDone: Words
}

export type MonitorPlan = {
  raise: PlannedAlert[]
  resolve: AlertKind[]
  /** Safe actions, in order. */
  pause: boolean
  stopTest: boolean
  revert: boolean
  codeOnScreen: boolean
}

const empty = (): MonitorPlan => ({
  raise: [],
  resolve: [],
  pause: false,
  stopTest: false,
  revert: false,
  codeOnScreen: false
})

export function monitorPlan(
  input: MonitorInput,
  now = new Date()
): MonitorPlan {
  const plan = empty()
  // The offer could not be read: nothing this run (never a pause).
  if (input.offer === 'unknown') return plan
  const name = `“${input.name}”`
  // The offer ended: pause first, nothing else matters while it is off.
  if (input.offer === 'ended') {
    plan.pause = true
    plan.stopTest = input.testRunning
    const code = input.code ? ` ${input.code}` : ''
    plan.raise.push({
      kind: 'offer_ended',
      needs: 'pause',
      done: {
        action: 'paused',
        message: `GROS paused ${name}: its offer${code} has ended, is above your limit, or does not work in your store. Choose another, then go live again.`
      },
      notDone: {
        action: 'none',
        message: `The offer${code} in ${name} has ended, is above your limit, or does not work in your store, and GROS could not pause the popup. Pause it, or choose another offer and go live again.`
      }
    })
    return plan
  }
  plan.resolve.push('offer_ended')

  const s = input.signals
  const liveHours = s.publishedAt
    ? (now.getTime() - new Date(s.publishedAt).getTime()) / 3_600_000
    : 0
  const storeSeen =
    !!s.storeSeenAt &&
    now.getTime() - new Date(s.storeSeenAt).getTime() < quietHours * 3_600_000
  // Low-traffic stores get no alarm for one quiet day: the popup must have
  // been quiet two days in a row, or quiet on a store that normally has
  // views; a popup never seen at all is told after one day.
  const quiet =
    liveHours >= quietHours &&
    s.viewsDay === 0 &&
    (!s.everSeen ||
      s.viewsWeek / 7 >= normalDailyViews ||
      (liveHours >= 2 * quietHours && s.viewsPrevDay === 0))
  if (quiet) {
    const words: Words = storeSeen
      ? {
          action: 'none',
          message: `Your store loads the GROS line, but no visitor saw ${name} in the last day. Check where it shows (pages, phone or desktop) and its timing on the popup’s page.`
        }
      : {
          action: 'none',
          message: `Your popup ${name} isn’t showing on your store: no visitor saw it in the last day. Check that the GROS line is in your theme (open the popup and follow “Add this one line”) and that your website address is right.`
        }
    plan.raise.push({
      kind: 'not_showing',
      needs: null,
      done: words,
      notDone: words
    })
  } else if (s.viewsDay > 0) plan.resolve.push('not_showing')

  if (s.viewsRevision >= noSignupViews && s.signupsRevision === 0) {
    plan.stopTest = input.testRunning
    plan.revert = input.grosChange
    const check = 'Check that the sign-up form works on your store.'
    const plain: Words = {
      action: 'none',
      message: `${name} gets views but no sign-ups. ${check}`
    }
    plan.raise.push(
      input.grosChange
        ? {
            kind: 'no_signups',
            needs: 'revert',
            done: {
              action: 'reverted',
              message: `${name} got views but no sign-ups after GROS’s last change, so GROS put back the version that worked.`
            },
            notDone: {
              action: 'none',
              message: `${name} gets views but no sign-ups since GROS’s last change. ${check}`
            }
          }
        : input.testRunning
          ? {
              kind: 'no_signups',
              needs: 'stopTest',
              done: {
                action: 'test_stopped',
                message: `${name} gets views but no sign-ups, so GROS stopped its test. ${check}`
              },
              notDone: plain
            }
          : { kind: 'no_signups', needs: null, done: plain, notDone: plain }
    )
  } else if (s.signupsRevision > 0) plan.resolve.push('no_signups')

  // GROS's welcome email was turned off or deleted in Klaviyo.
  if (input.welcome === 'live') plan.resolve.push('welcome_off')
  else if (input.welcome === 'off' && input.emailDelivery) {
    plan.codeOnScreen = true
    plan.raise.push({
      kind: 'welcome_off',
      needs: 'codeOnScreen',
      done: {
        action: 'code_on_screen',
        message: `The welcome email for ${name} is off in Klaviyo, so GROS now shows the code on screen. Turn it on again on the popup’s page.`
      },
      notDone: {
        action: 'none',
        message: `The welcome email for ${name} is off in Klaviyo, so visitors may not get their code. Turn it on again on the popup’s page.`
      }
    })
  }
  return plan
}

export type MonitorResult = { checked: number; alerts: number; actions: number }

/** Checks GROS's welcome email in Klaviyo; injectable for tests. */
export type WelcomeChecker = (
  db: Db,
  tenantId: string,
  listId: string,
  code: string
) => Promise<WelcomeCheck>

type Payload = {
  claimsDiscount?: boolean
  reward?: { codeId?: string; offerId?: string; code?: string | null } | null
  list?: { id?: string } | null
  success?: { showCode?: boolean }
  /** What other groups of shoppers get (POP-OFFER-202). */
  groups?: Record<string, { reward?: Payload['reward'] }>
}

/** The offers a live popup gives: a new visitor's, and the other groups'. */
export function givenOffers(published: Record<string, unknown> | null) {
  const live = (published ?? {}) as Payload
  return [
    ...(live.claimsDiscount === true ? [live.reward ?? null] : []),
    ...Object.values(live.groups ?? {}).map((g) => g.reward ?? null)
  ].flatMap((w) => {
    const id = w?.offerId ?? w?.codeId
    return id ? [{ id, code: w?.code ?? null }] : []
  })
}

async function brandName(db: Db, tenantId: string) {
  const { data } = await untyped(db)
    .from('brand_profiles')
    .select('brand_name')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  return String(data?.brand_name ?? '').trim() || 'our store'
}

const pageSize = 50

export async function runPopupMonitor(
  db: Db,
  options: { deadline: number; now?: Date; welcome?: WelcomeChecker | null }
): Promise<MonitorResult> {
  const result: MonitorResult = { checked: 0, alerts: 0, actions: 0 }
  const now = options.now ?? new Date()
  try {
    let after: string | null = null
    for (;;) {
      if (Date.now() > options.deadline) break
      const page = await listLivePopups(db, after, pageSize)
      if (!page.length) break
      after = page[page.length - 1]!.id
      for (const entry of page) {
        if (Date.now() > options.deadline) break
        await checkOne(db, entry, now, options.welcome ?? null, result)
      }
      if (page.length < pageSize) break
    }
  } catch (error) {
    logger.warn('popups.monitor_failed', {
      error: error instanceof Error ? error.message : 'unknown'
    })
  }
  return result
}

/** One live popup: read, plan, act, then tell (only what was done). */
/**
 * POP-IMG-101: the photo visitors see has words on it (a check found them
 * after it went live).
 * - GROS's own unchecked fallback: the next usable photo goes live in its
 *   place (`swap_popup_photo`: only the picture changes, never the owner's
 *   own photo). With the owner's unsaved edits, only what visitors see
 *   changes; his draft takes the new photo only while it still shows that
 *   fallback.
 * - The owner's own pick (or a version GROS cannot rebuild): a notice, never
 *   a swap.
 * True when the photo was swapped.
 */
async function photoCheck(
  db: Db,
  found: WorkerPopup,
  result: MonitorResult
): Promise<boolean> {
  const { popup, version } = found
  if (!version || popup.published_revision == null) return false
  const published = Number(popup.published_revision)
  let raw = (popup.content ?? {}) as Record<string, unknown>
  let rebuildable = true
  if (popup.revision !== published) {
    // The owner has unsaved edits: the live version is the published one.
    const live = await untyped(db).rpc('popup_worker_revision', {
      t: popup.tenant_id,
      popup: popup.id,
      revision: published
    })
    const row = live.data as {
      content?: unknown
      templateVersion?: number
    } | null
    if (live.error || !row?.content) return false
    raw = row.content as Record<string, unknown>
    rebuildable = Number(row.templateVersion) === Number(popup.template_version)
  }
  const content = parseContent(raw).content
  const image = content.values.image
  const markup = String(
    (popup.published_payload as { markup?: unknown } | null)?.markup ?? ''
  )
  if (!image || !markup.includes(image)) return false
  let photos
  try {
    photos = await readPhotoCandidates(db, popup.tenant_id)
  } catch {
    return false
  }
  const own = photos.find((p) => p.url === image)
  if (!own || !knownBadPhoto(own)) return false
  const ours =
    uncheckedImage(content) && content.sources.image === 'photo_library'
  if (!ours || !rebuildable) {
    // Never GROS's to change: the owner is told (once while it is open).
    const raised = await untyped(db).rpc('raise_popup_alert', {
      t: popup.tenant_id,
      popup: popup.id,
      alert_kind: 'photo_text',
      alert_action: 'none',
      words: `The photo in your live popup “${popup.name}” has words on it. Open it, choose another photo (Change photo), then go live again.`
    })
    if (raised.data === true) result.alerts++
    return false
  }
  const next = refreshPhoto(content, photos, imageSlotOf(version.compiled))
  if (next.values.image === image) return false
  // Only the picture's own keys change in the live version's content.
  const values = { ...(raw.values as Record<string, unknown>) }
  values.image = next.values.image
  const sources = { ...(raw.sources as Record<string, unknown>) }
  sources.image = 'photo_library'
  const changed: Record<string, unknown> = { ...raw, values, sources }
  delete changed.imageFocus
  delete changed.imageUnchecked
  if (next.imageFocus) changed.imageFocus = next.imageFocus
  if (next.imageUnchecked) changed.imageUnchecked = next.imageUnchecked
  const shown = (popup.published_payload as Payload | null)?.success?.showCode
  const payload = greetedAsLive(
    publishPayload(
      version.compiled,
      typeof shown === 'boolean'
        ? { ...next, success: { showCode: shown } }
        : next,
      await brandName(db, popup.tenant_id)
    ),
    popup.published_payload
  )
  const swapped = await untyped(db).rpc('swap_popup_photo', {
    t: popup.tenant_id,
    popup: popup.id,
    expected: published,
    content: changed,
    payload
  })
  if (swapped.error)
    logger.warn('popups.photo_swap_refused', { code: swapped.error.code })
  if (swapped.data !== true) return false
  result.actions++
  return true
}

async function checkOne(
  db: Db,
  entry: { id: string; tenant: string },
  now: Date,
  welcomeCheck: WelcomeChecker | null,
  result: MonitorResult
) {
  let found: WorkerPopup | null
  try {
    found = await readWorkerPopup(db, entry.tenant, entry.id)
  } catch {
    return
  }
  {
    const first = found?.popup
    if (!first || first.status !== 'published' || !found?.version) return
  }
  result.checked++
  // POP-IMG-101: a live photo found to have words: GROS's own fallback is
  // swapped (then the popup is read again and the other checks go on); the
  // owner's own pick gets a notice.
  if (await photoCheck(db, found!, result)) {
    try {
      found = await readWorkerPopup(db, entry.tenant, entry.id)
    } catch {
      return
    }
  }
  const popup = found?.popup
  const version = found?.version
  if (!popup || popup.status !== 'published' || !version) return
  const signals = await untyped(db).rpc('popup_monitor_signals', {
    t: popup.tenant_id,
    popup: popup.id
  })
  if (signals.error || !signals.data) return
  const sig = signals.data as Record<string, unknown>
  const content: PopupContent = parseContent(popup.content).content
  const live = (popup.published_payload ?? {}) as Payload
  const reward = live.reward ?? null
  let offer: MonitorInput['offer'] = 'none'
  const rewards = givenOffers(popup.published_payload)
  let ended: (typeof rewards)[number] | undefined
  if (rewards.length) {
    const approved = await approvedCodesOrNull(db, popup.tenant_id).catch(
      () => null
    )
    const ids = approved && approvedOfferIds(approved)
    ended = ids ? rewards.find((w) => !ids.has(w.id)) : undefined
    offer = !ids ? 'unknown' : ended ? 'ended' : 'ok'
  }
  const tests = await untyped(db)
    .from('popup_tests')
    .select('id,area,status,base_revision')
    .eq('popup_id', popup.id)
    .order('started_at', { ascending: false })
    .limit(20)
  if (tests.error) return
  const rows = tests.data ?? []
  const running = rows.find((t) => t.status === 'running')
  const publishedRevision = Number(popup.published_revision)
  const promoted = rows.find(
    (t) =>
      t.status === 'won' &&
      // An offer test's answer changes nothing: what follows is the owner's.
      t.area !== 'offer' &&
      Number(t.base_revision) === publishedRevision - 1
  )
  // GROS's welcome email for the live popup's own list and code.
  const liveList = live.list?.id
  const welcome: WelcomeCheck =
    welcomeCheck && sendsCodeByEmail(content) && liveList && reward?.code
      ? await welcomeCheck(db, popup.tenant_id, liveList, reward.code).catch(
          () => 'unknown' as const
        )
      : 'none'
  const plan = monitorPlan(
    {
      name: popup.name,
      signals: {
        publishedAt: (sig.publishedAt as string | null) ?? null,
        viewsDay: Number(sig.viewsDay ?? 0),
        viewsPrevDay: Number(sig.viewsPrevDay ?? 0),
        viewsWeek: Number(sig.viewsWeek ?? 0),
        everSeen: sig.everSeen !== false,
        viewsRevision: Number(sig.viewsRevision ?? 0),
        signupsRevision: Number(sig.signupsRevision ?? 0),
        storeSeenAt: (sig.storeSeenAt as string | null) ?? null
      },
      offer,
      code: ended ? ended.code : (reward?.code ?? null),
      welcome,
      emailDelivery: live.success?.showCode === false,
      testRunning: !!running,
      grosChange: !!promoted && popup.revision === popup.published_revision
    },
    now
  )
  const done = new Set<SafeAction>()
  if (plan.pause) {
    const paused = await untyped(db).rpc('pause_popup_for_safety', {
      t: popup.tenant_id,
      popup: popup.id
    })
    if (paused.data === true) done.add('pause')
  }
  if (plan.stopTest && running) {
    const stopped = await untyped(db).rpc(
      running.area === 'offer'
        ? 'finish_popup_offer_test'
        : 'finish_popup_test',
      {
        test: running.id,
        status: 'stopped',
        probability: null,
        lift: null,
        reason:
          'Visitors saw the popup but nobody signed up, so GROS stopped the test.'
      }
    )
    if (stopped.data === true) done.add('stopTest')
  }
  if (plan.revert && promoted) {
    const before = await untyped(db).rpc('popup_worker_revision', {
      t: popup.tenant_id,
      popup: popup.id,
      revision: publishedRevision - 1
    })
    const old = before.data as { content?: unknown } | null
    if (!before.error && old?.content) {
      // Put back with the delivery visitors have now.
      const shown = live.success?.showCode
      const back = parseContent(old.content).content
      const payload = greetedAsLive(
        publishPayload(
          version.compiled,
          typeof shown === 'boolean'
            ? { ...back, success: { showCode: shown } }
            : back,
          await brandName(db, popup.tenant_id)
        ),
        popup.published_payload
      )
      const reverted = await untyped(db).rpc('revert_popup_revision', {
        t: popup.tenant_id,
        popup: popup.id,
        expected: publishedRevision,
        to_revision: publishedRevision - 1,
        payload
      })
      if (reverted.data === true) done.add('revert')
    }
  }
  // Only the version visitors have now is published again (no edits since).
  if (plan.codeOnScreen && popup.revision === publishedRevision) {
    const payload = greetedAsLive(
      publishPayload(
        version.compiled,
        { ...content, success: { showCode: true } },
        await brandName(db, popup.tenant_id)
      ),
      popup.published_payload
    )
    const shown = await untyped(db).rpc('show_popup_code_on_screen', {
      t: popup.tenant_id,
      popup: popup.id,
      expected: publishedRevision,
      payload
    })
    if (shown.data === true) done.add('codeOnScreen')
  }
  result.actions += done.size
  for (const alert of plan.raise) {
    const words =
      !alert.needs || done.has(alert.needs) ? alert.done : alert.notDone
    const raised = await untyped(db).rpc('raise_popup_alert', {
      t: popup.tenant_id,
      popup: popup.id,
      alert_kind: alert.kind,
      alert_action: words.action,
      words: words.message
    })
    if (raised.data === true) result.alerts++
  }
  if (plan.resolve.length)
    await untyped(db).rpc('resolve_popup_alerts', {
      popup: popup.id,
      kinds: plan.resolve
    })
}
