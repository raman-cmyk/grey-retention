import 'server-only'
import type { Json } from '@/lib/supabase/database.types'
import { draftCreationEnabled } from '@/features/gros/work-worker'
import { liveSource } from '@/features/klaviyo-push/live'
import { KlaviyoError } from '@/lib/providers/klaviyo/client'
import { readDraft } from '@/lib/providers/klaviyo/drafts'
import {
  campaignMoveSchema,
  moveActive,
  moveRpc,
  moveTable,
  type MoveDb
} from './move-store'

/** Seconds before each next look: quick at first, then patient. */
const pauses = [2, 3, 5, 10, 30, 60, 180]
/** Klaviyo may have done it although the answer was lost. */
const uncertain = (error: unknown) =>
  !(error instanceof KlaviyoError) ||
  ['unavailable', 'invalid_response'].includes(error.kind)
const waitFor = (error: unknown) =>
  error instanceof KlaviyoError && error.kind === 'rate_limited'
    ? Math.max(5, error.details.retryAfterSeconds ?? 60)
    : null
const sameTime = (a: string | null, b: string | null) =>
  Date.parse(a ?? '') === Date.parse(b ?? '')

/**
 * CAMP-MOVE-001: one step of a move in Klaviyo. A scheduled campaign goes back
 * to draft, is scheduled for the new time, and is read back. The intent is
 * saved before each request; after a lost answer it only reads.
 * False when there is nothing to do.
 */
export async function runCampaignMove(
  db: MoveDb,
  id: string | null,
  deps: {
    connect?: ReturnType<typeof liveSource>['client']
    enabled?: () => boolean
    now?: () => number
  } = {}
) {
  const now = deps.now ?? Date.now
  const claim = await moveRpc(db)('claim_campaign_move', {
    target: id ?? undefined
  })
  if (claim.error || !claim.data) return false
  const move = campaignMoveSchema.parse(claim.data)
  const save = async (patch: Record<string, unknown>) => {
    const r = await moveRpc(db)('save_campaign_move', {
      target: move.id,
      lease: move.lease_token!,
      patch: patch as Json
    })
    if (r.error) throw new Error('Move lease changed.')
  }
  const later = (patch: Record<string, unknown>, seconds: number) =>
    save({
      ...patch,
      available_at: new Date(now() + seconds * 1000).toISOString(),
      release: true
    })
  const stop = (reverted: boolean, error: string) =>
    save({ state: 'stopped', reverted, error })
  /** Nothing was asked of Klaviyo yet: it simply keeps its old day. */
  const unsure = () =>
    move.started
      ? save({
          state: 'unknown',
          error:
            'Klaviyo did not confirm the new day. Check this campaign in Klaviyo.'
        })
      : stop(
          false,
          'Klaviyo did not answer. The campaign keeps its old day. Try again later.'
        )
  /** Read again a little later, a limited number of times. */
  const again = () =>
    move.checks >= pauses.length
      ? unsure()
      : later({ checks: move.checks + 1 }, pauses[move.checks]!)

  try {
    const client = await (deps.connect ?? liveSource(db).client)(move.tenant_id)
    if (!client) {
      await again()
      return true
    }
    const remote = await readDraft(client, move.message_id!)
    if (!remote || remote.campaignId !== move.campaign_id) {
      await unsure()
      return true
    }
    if (
      remote.status === 'scheduled' &&
      sameTime(remote.sendTime, move.to_at)
    ) {
      await save({ state: 'moved' })
      return true
    }
    if (remote.status !== 'draft' && remote.status !== 'scheduled') {
      if (move.started) await unsure()
      else
        await stop(
          false,
          'This campaign is already going out, or was cancelled in Klaviyo. It was not moved.'
        )
      return true
    }
    if (move.state === 'reverting' && !move.started) {
      if (remote.status === 'draft') {
        await stop(
          true,
          'This campaign was put back to draft in Klaviyo. It is not scheduled.'
        )
        return true
      }
      if (
        !sameTime(remote.sendTime, move.from_at) ||
        !client.revertCampaign ||
        !client.scheduleMessage ||
        !(deps.enabled ?? draftCreationEnabled)()
      ) {
        await stop(
          false,
          'This campaign changed in Klaviyo, or changes in Klaviyo are switched off. It was not moved.'
        )
        return true
      }
      await save({ started: true })
      move.started = true
      try {
        await client.revertCampaign(move.campaign_id!)
      } catch (error) {
        if (!uncertain(error)) {
          await stop(
            false,
            'Klaviyo did not allow this change. The campaign keeps its old day.'
          )
          return true
        }
      }
      await later({ checks: 0 }, 2)
      return true
    }
    if (remote.status === 'scheduled') {
      // Still the old time: the request is not done yet, or was never done.
      if (
        move.state === 'reverting' &&
        move.checks >= pauses.length &&
        sameTime(remote.sendTime, move.from_at)
      )
        await stop(
          false,
          'Klaviyo did not make this change. The campaign keeps its old day.'
        )
      else await again()
      return true
    }
    if (move.state === 'scheduling') {
      await again()
      return true
    }
    // A draft in Klaviyo now, by our own request: schedule the new time once.
    if (Date.parse(move.to_at!) < now() + 2 * 60_000) {
      await stop(
        true,
        'The new time passed before Klaviyo was ready. The campaign is a draft now. Schedule it again.'
      )
      return true
    }
    await save({ state: 'scheduling', checks: 0 })
    try {
      await client.scheduleMessage!(move.message_id!, move.to_at!)
    } catch (error) {
      const wait = waitFor(error)
      if (wait !== null) {
        // Refused before anything was done: ask once more after the wait.
        await later({ state: 'reverting', checks: 0 }, wait)
        return true
      }
      if (!uncertain(error)) {
        await stop(
          true,
          'Klaviyo did not accept the new time. The campaign is a draft now, so it will not send. Schedule it again.'
        )
        return true
      }
    }
    await later({ checks: 0 }, 2)
  } catch (error) {
    // A failed read changes nothing in Klaviyo: look again later.
    const wait = waitFor(error)
    await (wait !== null ? later({}, wait) : again()).catch(() => undefined)
  }
  return true
}

/** Finishes one move after the answer, even when the owner closes the page. */
export async function continueCampaignMove(
  db: MoveDb,
  id: string,
  deps: {
    run?: typeof runCampaignMove
    wait?: (ms: number) => Promise<void>
  } = {}
) {
  const wait =
    deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const deadline = Date.now() + 100_000
  while (Date.now() < deadline) {
    if (!(await (deps.run ?? runCampaignMove)(db, id))) return
    const row = await moveTable(db)
      .select('state,available_at')
      .eq('id', id)
      .maybeSingle()
    if (!row.data || !moveActive(row.data.state)) return
    const due = Date.parse(row.data.available_at) - Date.now()
    if (due > 20_000) return // The scheduled job goes on with it.
    await wait(Math.max(300, due + 200))
  }
}
