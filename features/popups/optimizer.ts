import 'server-only'
import { greetedAsLive } from './visitors'
import { logger } from '@/lib/logger'
import { buildPopup, publishPayload } from './build'
import {
  applyChange,
  changeAllowed,
  challengerInput,
  photoChange,
  summaryOf,
  teaserChange,
  timingChange,
  type Change,
  type ChallengerInput
} from './challenger'
import { parseContent, type PopupContent } from './content'
import {
  approvedCodesOrNull,
  listLivePopups,
  readBrandInputs,
  readWorkerPopup,
  untyped,
  type WorkerPopup
} from './data'
import { decide, nextAreas, type Counts, type TestArea } from './experiment'
import { cleanPhoto, cleanPhotos } from './photo-check'
import { imageSlotOf, rankPopupPhotos } from './photo-pick'
import { popupKind } from './autosetup'
import type { Db } from './lists'
import { offerEnd, type TestOffer } from './offer-test/model'
import { approvedOfferIds } from './offer-pick'

/**
 * POP-AUTO-103 (owner decision 3): the scheduled optimizer. Each run, with
 * the service client and a deadline:
 * 1. decides each running test (`decide`): promotes a winning challenger
 *    (a new published revision), keeps the live version, or stops a
 *    clearly worse challenger early; a test whose popup changed is stopped;
 * 2. starts the next test, one at a time per live popup, in the order
 *    headline → photo → button → timing → teaser, with a change GROS may
 *    make by itself (checked in code by `changeAllowed`).
 * Every step is one database command that checks the state again, so a
 * run that is repeated or overlaps another changes nothing twice. Popups
 * are read through the service-only worker reads; a read that fails skips
 * the popup this run (it never ends a test). A test never changes how the
 * code is delivered (on screen or by email): the live popup's delivery is
 * kept in every challenger and winner.
 * POP-OFFER-TEST-001: a test of two offers is the owner's. It is decided
 * by the same rules here, but its answer changes nothing: he chooses.
 */

/** Writes the words for a headline or button test (the metered AI agent). */
export type CopyWriter = (
  input: ChallengerInput,
  ctx: { tenantId: string; popupId: string }
) => Promise<Partial<Record<string, string>> | null>

export type OptimizerResult = {
  decided: number
  promoted: number
  started: number
  skipped: number
}

/** A popup waits this long after a test ends before the next one starts. */
export const restHours = 24
/** New tests started per run, so one run stays short. */
export const startsPerRun = 5

/** New popups considered per page of the live list. */
const pageSize = 50

/**
 * The content as visitors get it: the live popup's code delivery (shown on
 * screen until GROS's welcome email is on), whatever the saved content says.
 */
export function asDelivered(
  content: PopupContent,
  published: Record<string, unknown> | null
): PopupContent {
  const success = published?.success as { showCode?: unknown } | undefined
  return typeof success?.showCode === 'boolean'
    ? { ...content, success: { showCode: success.showCode } }
    : content
}

/** The popup, or `undefined` when it could not be read this run. */
async function readPopup(
  db: Db,
  tenantId: string,
  popupId: string
): Promise<WorkerPopup | null | undefined> {
  try {
    return await readWorkerPopup(db, tenantId, popupId)
  } catch (error) {
    logger.warn('popups.optimizer_read_failed', {
      error: error instanceof Error ? error.message : 'unknown'
    })
    return undefined
  }
}

async function tenantContext(db: Db, tenantId: string) {
  const { data } = await untyped(db)
    .from('tenants')
    .select('name,timezone')
    .eq('id', tenantId)
    .maybeSingle()
  return {
    tenantName: String(data?.name ?? 'Store'),
    timezone: String(data?.timezone ?? 'UTC')
  }
}

async function counts(db: Db, testId: string): Promise<Counts | null> {
  const { data, error } = await untyped(db).rpc('popup_test_counts', {
    test: testId
  })
  if (error || !data) return null
  const c = data as Record<string, unknown>
  return {
    viewsA: Number(c.viewsA ?? 0),
    signupsA: Number(c.signupsA ?? 0),
    viewsB: Number(c.viewsB ?? 0),
    signupsB: Number(c.signupsB ?? 0)
  }
}

async function finish(
  db: Db,
  testId: string,
  status: 'won' | 'lost' | 'stopped',
  probability: number | null,
  lift: number | null,
  reason: string,
  promoted?: { content: PopupContent; payload: unknown }
) {
  // The database counts the arms itself and keeps the final numbers.
  const { data, error } = await untyped(db).rpc('finish_popup_test', {
    test: testId,
    status,
    probability,
    lift,
    reason,
    content: promoted?.content ?? null,
    payload: promoted?.payload ?? null
  })
  if (error) {
    logger.warn('popups.optimizer_finish_failed', { code: error.code })
    return false
  }
  return data === true
}

/** Step 1: decide the running tests. */
async function decideRunning(
  db: Db,
  result: OptimizerResult,
  deadline: number,
  now: Date
) {
  const { data, error } = await untyped(db)
    .from('popup_tests')
    .select('id,tenant_id,popup_id,area,base_revision,change,offers,started_at')
    .eq('status', 'running')
    .order('started_at', { ascending: true })
    .limit(100)
  if (error) throw new Error(error.message ?? 'popup tests')
  for (const t of data ?? []) {
    if (Date.now() > deadline) break
    const found = await readPopup(db, String(t.tenant_id), String(t.popup_id))
    // Could not read it this run: try again next run, change nothing.
    if (found === undefined) continue
    const popup = found?.popup
    if (t.area === 'offer') {
      if (await decideOffer(db, t, popup ?? null, now)) result.decided++
      continue
    }
    if (
      !popup ||
      popup.status !== 'published' ||
      popup.published_revision !== Number(t.base_revision) ||
      popup.revision !== popup.published_revision
    ) {
      // The owner changed, paused or replaced it: the test ends unread.
      await finish(
        db,
        String(t.id),
        'stopped',
        null,
        null,
        'You changed this popup, so GROS stopped the test and kept your version.'
      )
      result.decided++
      continue
    }
    const c = await counts(db, String(t.id))
    if (!c) continue
    const d = decide(c, String(t.started_at), now)
    if (d.action === 'continue') continue
    result.decided++
    if (d.action !== 'promote') {
      await finish(
        db,
        String(t.id),
        d.action === 'stop' ? 'stopped' : 'lost',
        d.probability,
        d.lift,
        d.reason
      )
      continue
    }
    const content = parseContent(popup.content).content
    const area = String(t.area) as TestArea
    const change = (t.change ?? {}) as Change
    const brand = await readBrandInputs(
      db,
      popup.tenant_id,
      await tenantContext(db, popup.tenant_id),
      { lists: false, privacy: false }
    )
    const clean = new Set(cleanPhotos(brand.photos).map((p) => p.url))
    // Checked again at promotion: the photo may have been re-checked since.
    if (!changeAllowed(area, change, content, clean)) {
      await finish(
        db,
        String(t.id),
        'stopped',
        d.probability,
        d.lift,
        'The new version could no longer be used, so GROS kept your version.'
      )
      continue
    }
    if (!found.version) continue
    const next = applyChange(content, change, brand.photos)
    // Saved as the owner chose it; published with the live delivery.
    const payload = greetedAsLive(
      publishPayload(
        found.version.compiled,
        asDelivered(next, popup.published_payload),
        brand.brandName
      ),
      popup.published_payload
    )
    if (
      await finish(db, String(t.id), 'won', d.probability, d.lift, d.reason, {
        content: next,
        payload
      })
    )
      result.promoted++
  }
}

/**
 * An offer test: ended when what visitors see changed, when its second
 * offer can no longer be given, or when there is an answer. A popup that is
 * only turned off, or has a draft that is not live yet, keeps its test.
 */
async function decideOffer(
  db: Db,
  t: Record<string, unknown>,
  popup: WorkerPopup['popup'] | null,
  now: Date
): Promise<boolean> {
  const end = async (
    status: 'won' | 'lost' | 'stopped',
    reason: string,
    probability: number | null = null,
    lift: number | null = null
  ) => {
    const { data, error } = await untyped(db).rpc('finish_popup_offer_test', {
      test: t.id,
      status,
      probability,
      lift,
      reason
    })
    if (error)
      logger.warn('popups.optimizer_finish_failed', { code: error.code })
    return !error && data === true
  }
  if (
    !popup ||
    popup.status === 'archived' ||
    popup.published_revision !== Number(t.base_revision)
  )
    return end('stopped', 'You changed this popup, so GROS stopped the test.')
  const offers = t.offers as { a: TestOffer; b: TestOffer }
  const given = await approvedCodesOrNull(db, String(t.tenant_id)).catch(
    () => null
  )
  const second = offers.b.reward?.offerId ?? offers.b.reward?.codeId
  if (given && !approvedOfferIds(given).has(String(second)))
    return end(
      'stopped',
      `${offers.b.label} ended or is above your limit, so GROS stopped the test.`
    )
  const c = await counts(db, String(t.id))
  if (!c) return false
  const d = decide(c, String(t.started_at), now)
  if (d.action === 'continue') return false
  const { status, reason } = offerEnd(d, c, offers.a.label, offers.b.label)
  return end(status, reason, d.probability, d.lift)
}

/** Step 2: start the next test on live popups with none running. */
async function startNext(
  db: Db,
  result: OptimizerResult,
  deadline: number,
  now: Date,
  write: CopyWriter | null
) {
  let starts = 0
  let after: string | null = null
  // Every live popup, in id order, page by page (an ordered cursor).
  for (;;) {
    if (Date.now() > deadline || starts >= startsPerRun) return
    const page = await listLivePopups(db, after, pageSize)
    if (!page.length) return
    after = page[page.length - 1]!.id
    for (const entry of page) {
      if (Date.now() > deadline || starts >= startsPerRun) return
      const outcome = await startOne(db, entry, deadline, now, write)
      if (outcome === 'started') {
        result.started++
        starts++
      } else if (outcome === 'skipped') result.skipped++
    }
    if (page.length < pageSize) return
  }
}

/** The next test for one live popup: started, skipped, or not its turn. */
async function startOne(
  db: Db,
  entry: { id: string; tenant: string },
  deadline: number,
  now: Date,
  write: CopyWriter | null
): Promise<'started' | 'skipped' | 'waiting'> {
  const history = await untyped(db)
    .from('popup_tests')
    .select('area,status,change,ended_at')
    .eq('popup_id', entry.id)
    .order('started_at', { ascending: false })
    .limit(20)
  if (history.error) return 'waiting'
  const tests = history.data ?? []
  if (tests.some((h) => h.status === 'running')) return 'waiting'
  const last = tests[0]
  if (
    last?.ended_at &&
    now.getTime() - new Date(String(last.ended_at)).getTime() <
      restHours * 3_600_000
  )
    return 'waiting'
  const found = await readPopup(db, entry.tenant, entry.id)
  if (!found?.version) return 'waiting'
  const { popup, version, resting } = found
  if (
    popup.status !== 'published' ||
    popup.revision !== popup.published_revision
  )
    return 'waiting'
  const content = parseContent(popup.content).content
  const brand = await readBrandInputs(
    db,
    popup.tenant_id,
    await tenantContext(db, popup.tenant_id),
    { lists: false, privacy: false }
  )
  // POP-IMG-101: photo tests try the best-ranked clean photos for this
  // style's picture first (checked clean only, never a fallback).
  const clean = rankPopupPhotos(
    brand.photos,
    imageSlotOf(version.compiled)
  ).filter((p) => !!p.check && cleanPhoto(p.check))
  const cleanUrls = new Set(clean.map((p) => p.url))
  const tried = tests.flatMap((h) =>
    Object.values(((h.change ?? {}) as Change).values ?? {}).filter(
      (v): v is string => typeof v === 'string'
    )
  )
  for (const area of nextAreas((last?.area as TestArea) ?? null)) {
    if (Date.now() > deadline) break
    // An area GROS could not make a usable change for rests a while.
    if (resting[area]) continue
    let change: Change | null = null
    let fromAi = false
    if (area === 'photo')
      change = photoChange(
        content,
        clean.filter((p) => !tried.includes(p.url))
      )
    else if (area === 'timing') change = timingChange(content)
    else if (area === 'teaser') change = teaserChange(content)
    else if (write) {
      fromAi = true
      const values = await write(
        challengerInput(
          area,
          content,
          brand.brandName,
          popupKind({ category: '', tags: [] }, version.compiled),
          tried
        ),
        { tenantId: popup.tenant_id, popupId: popup.id }
      ).catch(() => null)
      change = values ? { values } : null
    }
    if (!change || !changeAllowed(area, change, content, cleanUrls)) {
      // The writer gave nothing usable: this area rests (a day, then
      // longer), so GROS does not pay for the same refusal every run.
      if (fromAi) {
        const { error } = await untyped(db).rpc('rest_popup_test_area', {
          t: popup.tenant_id,
          popup: popup.id,
          area
        })
        if (error)
          logger.warn('popups.optimizer_rest_failed', { code: error.code })
      }
      continue
    }
    // The challenger keeps the live popup's code delivery.
    const challenger = asDelivered(
      applyChange(content, change, brand.photos),
      popup.published_payload
    )
    const built = buildPopup(version.compiled, challenger, {
      brandName: brand.brandName,
      mode: 'live'
    })
    const payload = greetedAsLive(
      publishPayload(version.compiled, challenger, brand.brandName),
      popup.published_payload
    )
    const { error } = await untyped(db).rpc('start_popup_test', {
      t: popup.tenant_id,
      popup: popup.id,
      area,
      base_revision: popup.published_revision,
      change,
      summary: summaryOf(area, content, change),
      challenger: {
        markup: built.markup,
        styles: built.styles,
        display: payload.display,
        teaserLabel: payload.teaserLabel,
        primary: payload.primary,
        onPrimary: payload.onPrimary,
        // A headline test shows every visitor the headline it tries.
        ...(area !== 'headline' && payload.versions
          ? { versions: payload.versions }
          : {})
      }
    })
    if (error) {
      logger.warn('popups.optimizer_start_failed', { code: error.code })
      return 'waiting'
    }
    return 'started'
  }
  return 'skipped'
}

/** One run of the optimizer. Never throws: problems are logged. */
export async function runPopupOptimizer(
  db: Db,
  options: { deadline: number; write?: CopyWriter | null; now?: Date }
): Promise<OptimizerResult> {
  const result: OptimizerResult = {
    decided: 0,
    promoted: 0,
    started: 0,
    skipped: 0
  }
  const now = options.now ?? new Date()
  try {
    // Connection hashes are kept one day only (visitor privacy).
    const cleared = await untyped(db).rpc('clear_popup_ip_hashes')
    if (cleared.error)
      logger.warn('popups.ip_hashes_not_cleared', { code: cleared.error.code })
    await decideRunning(db, result, options.deadline, now)
    await startNext(db, result, options.deadline, now, options.write ?? null)
  } catch (error) {
    logger.warn('popups.optimizer_failed', {
      error: error instanceof Error ? error.message : 'unknown'
    })
  }
  return result
}
