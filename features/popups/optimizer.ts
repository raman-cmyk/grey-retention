import 'server-only'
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
import { readBrandInputs, readVersion, untyped } from './data'
import { decide, nextAreas, type Counts, type TestArea } from './experiment'
import { cleanPhotos } from './photo-check'
import { popupKind } from './autosetup'
import type { Db } from './lists'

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
 * run that is repeated or overlaps another changes nothing twice.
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

type PopupRow = {
  id: string
  tenant_id: string
  status: string
  revision: number
  published_revision: number | null
  content: unknown
  template_id: string
  template_version: number
}

const popupColumns =
  'id,tenant_id,status,revision,published_revision,content,template_id,template_version'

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
  c: Counts | null,
  probability: number | null,
  lift: number | null,
  reason: string,
  promoted?: { content: PopupContent; payload: unknown }
) {
  const { data, error } = await untyped(db).rpc('finish_popup_test', {
    test: testId,
    status,
    counts: c ?? {},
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
    .select('id,tenant_id,popup_id,area,base_revision,change,started_at')
    .eq('status', 'running')
    .limit(100)
  if (error) throw new Error(error.message ?? 'popup tests')
  for (const t of data ?? []) {
    if (Date.now() > deadline) break
    const found = await untyped(db)
      .from('brand_popups')
      .select(popupColumns)
      .eq('tenant_id', t.tenant_id)
      .eq('id', t.popup_id)
      .maybeSingle()
    const popup = found.data as PopupRow | null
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
        await counts(db, String(t.id)),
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
        c,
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
        c,
        d.probability,
        d.lift,
        'The new version could no longer be used, so GROS kept your version.'
      )
      continue
    }
    const version = await readVersion(
      db,
      popup.template_id,
      popup.template_version
    )
    if (!version) continue
    const next = applyChange(content, change, brand.photos)
    const payload = publishPayload(version.compiled, next, brand.brandName)
    if (
      await finish(
        db,
        String(t.id),
        'won',
        c,
        d.probability,
        d.lift,
        d.reason,
        {
          content: next,
          payload
        }
      )
    )
      result.promoted++
  }
}

/** Step 2: start the next test on live popups with none running. */
async function startNext(
  db: Db,
  result: OptimizerResult,
  deadline: number,
  now: Date,
  write: CopyWriter | null
) {
  const live = await untyped(db)
    .from('brand_popups')
    .select(popupColumns)
    .eq('status', 'published')
    .limit(200)
  if (live.error) throw new Error(live.error.message ?? 'live popups')
  let starts = 0
  for (const popup of (live.data ?? []) as unknown as PopupRow[]) {
    if (Date.now() > deadline || starts >= startsPerRun) break
    if (popup.revision !== popup.published_revision) continue
    const history = await untyped(db)
      .from('popup_tests')
      .select('area,status,change,ended_at')
      .eq('popup_id', popup.id)
      .order('started_at', { ascending: false })
      .limit(20)
    if (history.error) continue
    const tests = history.data ?? []
    if (tests.some((h) => h.status === 'running')) continue
    const last = tests[0]
    if (
      last?.ended_at &&
      now.getTime() - new Date(String(last.ended_at)).getTime() <
        restHours * 3_600_000
    )
      continue
    const content = parseContent(popup.content).content
    const brand = await readBrandInputs(
      db,
      popup.tenant_id,
      await tenantContext(db, popup.tenant_id),
      { lists: false, privacy: false }
    )
    const clean = cleanPhotos(brand.photos)
    const cleanUrls = new Set(clean.map((p) => p.url))
    const version = await readVersion(
      db,
      popup.template_id,
      popup.template_version
    )
    if (!version) continue
    const tried = tests.flatMap((h) =>
      Object.values(((h.change ?? {}) as Change).values ?? {}).filter(
        (v): v is string => typeof v === 'string'
      )
    )
    let started = false
    for (const area of nextAreas((last?.area as TestArea) ?? null)) {
      if (Date.now() > deadline) break
      let change: Change | null = null
      if (area === 'photo') change = photoChange(content, clean)
      else if (area === 'timing') change = timingChange(content)
      else if (area === 'teaser') change = teaserChange(content)
      else if (write) {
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
      if (!change || !changeAllowed(area, change, content, cleanUrls)) continue
      const challenger = applyChange(content, change, brand.photos)
      const built = buildPopup(version.compiled, challenger, {
        brandName: brand.brandName,
        mode: 'live'
      })
      const payload = publishPayload(
        version.compiled,
        challenger,
        brand.brandName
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
          onPrimary: payload.onPrimary
        }
      })
      if (error)
        logger.warn('popups.optimizer_start_failed', { code: error.code })
      else {
        result.started++
        starts++
      }
      started = true
      break
    }
    if (!started) result.skipped++
  }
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
    await decideRunning(db, result, options.deadline, now)
    await startNext(db, result, options.deadline, now, options.write ?? null)
  } catch (error) {
    logger.warn('popups.optimizer_failed', {
      error: error instanceof Error ? error.message : 'unknown'
    })
  }
  return result
}
