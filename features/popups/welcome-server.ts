import 'server-only'
import { readFooterBrand } from '@/features/brand-footer/data'
import { brandFooterHtml } from '@/features/brand-footer/render'
import { klaviyoWritesUnlocked } from '@/lib/env/server'
import { logger } from '@/lib/logger'
import { KlaviyoError } from '@/lib/providers/klaviyo/client'
import {
  accountSenderOf,
  accountSenderPath,
  flowIdOf,
  flowPath,
  flowsTriggeredPath,
  triggeredFlowsOf,
  welcomeFlowName,
  type TriggeredFlow
} from '@/lib/providers/klaviyo/popup-setup'
import { createServiceClient } from '@/lib/supabase/service'
import { untyped } from './data'
import { offerInline } from './content'
import { liveKlaviyoClient, type Db } from './lists'
import {
  welcomeEmailHtml,
  welcomeEmailText,
  welcomeFromFlows,
  type WelcomeEmail,
  type WelcomeState
} from './welcome-email'

/**
 * POP-AUTO-102 (owner decision 2, review follow-up): reading, making and
 * turning on the popup's welcome flow in the store's Klaviyo, through the
 * typed client only. GROS makes it (as a draft) only on the owner's "Make
 * the welcome email" click, one flow per list and code, and turns it on
 * only on the owner's own Turn on, only for a flow GROS made.
 */

type Row = {
  code: string
  flowId: string | null
  templateId: string | null
  state: 'creating' | 'draft' | 'live' | 'off' | 'retired' | 'failed'
  note: string
}

async function rows(db: Db, tenantId: string, listId: string) {
  const { data, error } = await untyped(db)
    .from('popup_welcome_flows')
    .select('code,flow_id,template_id,state,note,updated_at')
    .eq('tenant_id', tenantId)
    .eq('list_id', listId)
    .order('updated_at', { ascending: false })
    .limit(50)
  if (error) throw new Error(error.message ?? 'welcome flows')
  return ((data ?? []) as Record<string, unknown>[]).map((r): Row => ({
    code: String(r.code),
    flowId: (r.flow_id as string | null) ?? null,
    templateId: (r.template_id as string | null) ?? null,
    state: r.state as Row['state'],
    note: String(r.note ?? '')
  }))
}

/** A Klaviyo failure in the owner's words. */
export function welcomeFailureWords(error: unknown): string {
  const e = error instanceof KlaviyoError ? error : null
  switch (e?.kind) {
    case 'write_locked':
      return 'Klaviyo changes are switched off for this account, so GROS cannot make your welcome email yet. Your popup shows the code on screen.'
    case 'bad_key':
      return 'Your Klaviyo key no longer works. Connect Klaviyo again.'
    case 'missing_scope':
      return 'Your Klaviyo key cannot make flows. Give it the Flows and Templates write permissions in Klaviyo.'
    case 'rate_limited':
    case 'unavailable':
      return 'Klaviyo did not answer. Try again in a minute.'
    default:
      return 'Klaviyo did not make the welcome email. Try again.'
  }
}

/** The flows a list triggers (Klaviyo, read only), briefly remembered. */
const flowCache = new Map<string, { at: number; flows: TriggeredFlow[] }>()
const flowCacheMs = 60_000

async function listFlows(
  db: Db,
  tenantId: string,
  listId: string,
  fresh: boolean
): Promise<TriggeredFlow[] | { error: string }> {
  const key = `${tenantId}:${listId}`
  const hit = flowCache.get(key)
  if (!fresh && hit && Date.now() - hit.at < flowCacheMs) return hit.flows
  const live = await liveKlaviyoClient(db, tenantId)
  if ('error' in live) return { error: live.error }
  const flows = triggeredFlowsOf(
    await live.client.get(flowsTriggeredPath(listId), 'flows:read')
  )
  if (flowCache.size > 500) flowCache.clear()
  flowCache.set(key, { at: Date.now(), flows })
  return flows
}

/** For tests: forget what Klaviyo said. */
export function forgetWelcomeReads() {
  flowCache.clear()
}

/**
 * Where the popup's welcome email stands for this list and code. Only
 * GROS's own flow for exactly this code counts as on. Never throws.
 * `fresh` skips the one-minute memory of Klaviyo's answer.
 */
export async function readWelcome(
  db: Db,
  tenantId: string,
  listId: string,
  code: string,
  options: { fresh?: boolean } = {}
): Promise<WelcomeState> {
  try {
    const own = await rows(db, tenantId, listId)
    const mine = own.find((r) => r.code === code)
    const name = welcomeFlowName(code)
    if (mine?.flowId) {
      if (mine.state === 'live')
        return { state: 'live', name, flowId: mine.flowId }
      if (mine.state === 'off')
        return { state: 'off', name, flowId: mine.flowId }
      if (mine.state === 'draft' || mine.state === 'retired')
        return { state: 'draft', name, flowId: mine.flowId }
    }
    if (mine?.state === 'creating') return { state: 'creating' }
    if (mine?.state === 'failed') return { state: 'failed', note: mine.note }
    const older = own.find(
      (r) => r.code !== code && ['live', 'draft', 'off'].includes(r.state)
    )
    if (older) return { state: 'needs_update', oldCode: older.code }
    const flows = await listFlows(db, tenantId, listId, !!options.fresh)
    if ('error' in flows) return { state: 'unknown', note: flows.error }
    return welcomeFromFlows(flows, name)
  } catch (error) {
    logger.warn('popups.welcome_read_failed', {
      kind: error instanceof KlaviyoError ? error.kind : 'unknown'
    })
    return { state: 'unknown', note: 'Your Klaviyo flows could not be read.' }
  }
}

const idOf = (body: unknown) => {
  const id = (body as { data?: { id?: unknown } } | null)?.data?.id
  return typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : null
}

/** A template GROS made before under this exact name, if Klaviyo has one. */
async function findTemplate(
  get: (path: string) => Promise<unknown>,
  name: string
) {
  try {
    const filter = encodeURIComponent(
      `equals(name,"${name.replace(/"/g, '')}")`
    )
    const body = (await get(
      `/api/templates?filter=${filter}&fields[template]=name`
    )) as { data?: unknown[] } | null
    const first = Array.isArray(body?.data) ? body.data[0] : null
    return idOf({ data: first })
  } catch {
    return null
  }
}

/** Which states the owner's "Make the welcome email" acts on. */
export function canMakeWelcome(w: WelcomeState) {
  return (
    w.state === 'missing' ||
    w.state === 'failed' ||
    w.state === 'needs_update' ||
    (w.state === 'other' && !w.live)
  )
}

/**
 * The owner's "Make the welcome email": for this list and the popup's
 * current code, a draft flow (template, then flow) in his Klaviyo. One
 * click makes it once (a claim row with a token); a retry after a failure
 * first looks in Klaviyo for the flow and template GROS may already have
 * made under their exact names, so nothing is made twice.
 */
export async function ensureWelcomeFlow(
  db: Db,
  tenantId: string,
  listId: string,
  email: WelcomeEmail
): Promise<WelcomeState> {
  const now = await readWelcome(db, tenantId, listId, email.code, {
    fresh: true
  })
  if (!canMakeWelcome(now)) return now
  const service = createServiceClient()
  if (!service)
    return { state: 'unknown', note: 'Your welcome email could not be set up.' }
  const live = await liveKlaviyoClient(db, tenantId, process.env, 15_000)
  if ('error' in live) return { state: 'unknown', note: live.error }
  const claim = await untyped(db).rpc('claim_popup_welcome_flow', {
    t: tenantId,
    list: listId,
    code: email.code
  })
  if (claim.error)
    return { state: 'unknown', note: 'Your welcome email could not be set up.' }
  // Another click is making it right now.
  const token = typeof claim.data === 'string' ? claim.data : null
  if (!token) return { state: 'creating' }
  const name = welcomeFlowName(email.code)
  const before = (await rows(db, tenantId, listId).catch(() => [])).find(
    (r) => r.code === email.code
  )
  const finish = (
    state: 'draft' | 'failed',
    flow: string | null,
    template: string | null,
    note: string
  ) =>
    untyped(service).rpc('finish_popup_welcome_flow', {
      t: tenantId,
      list: listId,
      code: email.code,
      token,
      flow,
      template,
      state,
      note
    })
  let template: string | null = before?.templateId ?? null
  try {
    // A flow GROS made before (an answer lost on the way back) is adopted.
    const existing = triggeredFlowsOf(
      await live.client.get(flowsTriggeredPath(listId), 'flows:read')
    ).find((f) => f.name === name && !f.archived)
    if (existing) {
      const done = await finish('draft', existing.id, template, '')
      if (done.error || done.data !== true)
        return { state: 'unknown', note: 'Reload the page.' }
      flowCache.delete(`${tenantId}:${listId}`)
      return { state: 'draft', name, flowId: existing.id }
    }
    template ??= await findTemplate(
      (path) => live.client.get(path, 'templates:read'),
      `${name} email`.slice(0, 120)
    )
    // No template either for a flow that cannot be made (FLOW-125).
    if (!klaviyoWritesUnlocked())
      throw new KlaviyoError('write_locked', { endpoint: '/api/flows' })
    if (!template) {
      // GROS-FOOTER-001: unread or not chosen, the plain line.
      const own = await readFooterBrand(db, tenantId).catch(() => null)
      const footer = own?.style
        ? brandFooterHtml(
            own.brand,
            { style: own.style, socials: own.socials },
            'klaviyo'
          )
        : null
      template = idOf(
        await live.client.write(
          'POST',
          '/api/templates',
          {
            data: {
              type: 'template',
              attributes: {
                name: `${name} email`.slice(0, 120),
                editor_type: 'CODE',
                html: welcomeEmailHtml(email, footer),
                text: welcomeEmailText(email)
              }
            }
          },
          'templates:write'
        )
      )
    }
    if (!template || !live.client.createWelcomeFlow)
      throw new KlaviyoError('invalid_response', { endpoint: '/api/templates' })
    // The account's own default sender, when Klaviyo gives one.
    const sender = await live.client
      .get(accountSenderPath, 'accounts:read')
      .then(accountSenderOf)
      .catch(() => ({ fromEmail: null, fromLabel: null }))
    const flowId = flowIdOf(
      await live.client.createWelcomeFlow({
        listId,
        templateId: template,
        code: email.code,
        offer: offerInline(email.offer).replace(/"/g, ''),
        ...sender
      })
    )
    if (!flowId)
      throw new KlaviyoError('invalid_response', { endpoint: '/api/flows' })
    const done = await finish('draft', flowId, template, '')
    if (done.error || done.data !== true)
      logger.warn('popups.welcome_not_recorded', { code: done.error?.code })
    flowCache.delete(`${tenantId}:${listId}`)
    return { state: 'draft', name, flowId }
  } catch (error) {
    logger.warn('popups.welcome_create_failed', {
      kind: error instanceof KlaviyoError ? error.kind : 'unknown'
    })
    const note = welcomeFailureWords(error)
    await finish('failed', null, template, note)
    return { state: 'failed', note }
  }
}

/** A list and code a live popup sends by email right now. */
export type LiveWelcome = { list: string; code: string }

const sameKey = (a: LiveWelcome, list: string, code: string) =>
  a.list === list && a.code === code

/**
 * Sets GROS's welcome flows back to draft in Klaviyo (only those that are
 * live) and records them retired. Returns the codes it could not switch
 * off. `rows` are GROS's own rows; never a flow a live popup relies on.
 */
async function retire(
  db: Db,
  tenantId: string,
  targets: (Row & { list: string })[],
  setStatus:
    ((flowId: string, status: 'live' | 'draft') => Promise<unknown>) | null
): Promise<string[]> {
  const service = createServiceClient()
  const failed: string[] = []
  for (const old of targets) {
    if (!old.flowId) continue
    try {
      if (old.state === 'live') {
        if (!setStatus)
          throw new KlaviyoError('invalid_response', { endpoint: '/api/flows' })
        await setStatus(old.flowId, 'draft')
      }
      const marked = await untyped(service ?? db).rpc(
        'mark_popup_welcome_flow',
        {
          t: tenantId,
          list: old.list,
          code: old.code,
          flow: old.flowId,
          state: 'retired'
        }
      )
      if (marked.error)
        logger.warn('popups.welcome_not_recorded', { code: marked.error.code })
    } catch (error) {
      logger.warn('popups.welcome_retire_failed', {
        kind: error instanceof KlaviyoError ? error.kind : 'unknown'
      })
      failed.push(old.code)
    }
  }
  return failed
}

/**
 * The owner's Turn on: GROS's own flow for this list and code goes live
 * in Klaviyo (checked by reading it back). First, GROS's other welcome
 * flows on the same list (earlier codes) go back to draft, so two GROS
 * welcome emails are never both live; if one cannot be switched off,
 * nothing is turned on (a retry finishes the job). A flow a live popup
 * still sends by email is never switched off here: Turn on is refused and
 * the owner goes live with the new code first.
 */
export async function turnOnWelcome(
  db: Db,
  tenantId: string,
  listId: string,
  code: string,
  liveByEmail: readonly LiveWelcome[] = []
): Promise<{ ok: true } | { error: string }> {
  const own = await rows(db, tenantId, listId).catch(() => null)
  const mine = own?.find((r) => r.code === code)
  if (!mine?.flowId || !['draft', 'off', 'retired'].includes(mine.state))
    return {
      error: 'There is no welcome email from GROS to turn on. Reload the page.'
    }
  const others = (own ?? []).filter(
    (r) =>
      r.code !== code &&
      !!r.flowId &&
      ['draft', 'live', 'off'].includes(r.state)
  )
  const relied = others.find(
    (r) =>
      r.state === 'live' && liveByEmail.some((w) => sameKey(w, listId, r.code))
  )
  if (relied)
    return {
      error: `Your live popup still sends ${relied.code} with its welcome email. Go live with the new code first, then turn this one on.`
    }
  const service = createServiceClient()
  if (!service) return { error: 'Your welcome email could not be turned on.' }
  const live = await liveKlaviyoClient(db, tenantId, process.env, 15_000)
  if ('error' in live) return { error: live.error }
  try {
    if (!live.client.setWelcomeFlowStatus)
      throw new KlaviyoError('invalid_response', { endpoint: '/api/flows' })
    const setStatus = live.client.setWelcomeFlowStatus.bind(live.client)
    const stuck = await retire(
      db,
      tenantId,
      others.map((r) => ({ ...r, list: listId })),
      setStatus
    )
    if (stuck.length)
      return {
        error: `GROS could not switch off your earlier welcome email (${stuck.join(', ')}) in Klaviyo, so it did not turn this one on. Try again.`
      }
    await setStatus(mine.flowId, 'live')
    const read = (await live.client.get(
      `${flowPath(mine.flowId)}?fields[flow]=status`,
      'flows:read'
    )) as { data?: { attributes?: { status?: string } } } | null
    if (read?.data?.attributes?.status !== 'live')
      return {
        error:
          'Klaviyo has not confirmed the welcome email is on. Check it in Klaviyo.'
      }
    const marked = await untyped(service).rpc('mark_popup_welcome_flow', {
      t: tenantId,
      list: listId,
      code,
      flow: mine.flowId,
      state: 'live'
    })
    if (marked.error)
      logger.warn('popups.welcome_not_recorded', { code: marked.error.code })
    flowCache.delete(`${tenantId}:${listId}`)
    return { ok: true }
  } catch (error) {
    logger.warn('popups.welcome_turn_on_failed', {
      kind: error instanceof KlaviyoError ? error.kind : 'unknown'
    })
    const e = error instanceof KlaviyoError ? error : null
    return {
      error:
        e?.kind === 'write_locked'
          ? 'Klaviyo changes are switched off for this account, so GROS cannot turn it on yet. Your popup keeps showing the code on screen.'
          : welcomeFailureWords(error).replace(' make ', ' turn on ')
    }
  }
}

/**
 * After Go live: GROS's welcome flows the new live popup no longer uses
 * (another code or another list) go back to draft and are retired, so a
 * sign-up never gets an old code. Returns the codes still live in Klaviyo
 * that GROS could not switch off. Never throws.
 */
export async function retireUnusedWelcomeFlows(
  db: Db,
  tenantId: string,
  keep: LiveWelcome | null
): Promise<string[]> {
  try {
    const { data, error } = await untyped(db)
      .from('popup_welcome_flows')
      .select('list_id,code,flow_id,template_id,state,note')
      .eq('tenant_id', tenantId)
      .in('state', ['draft', 'live', 'off'])
      .limit(50)
    if (error) return []
    const targets = ((data ?? []) as Record<string, unknown>[])
      .map((r) => ({
        list: String(r.list_id),
        code: String(r.code),
        flowId: (r.flow_id as string | null) ?? null,
        templateId: (r.template_id as string | null) ?? null,
        state: r.state as Row['state'],
        note: String(r.note ?? '')
      }))
      .filter((r) => !!r.flowId && !(keep && sameKey(keep, r.list, r.code)))
    if (!targets.length) return []
    const needsKlaviyo = targets.some((r) => r.state === 'live')
    let setStatus:
      ((flowId: string, status: 'live' | 'draft') => Promise<unknown>) | null =
      null
    if (needsKlaviyo) {
      const live = await liveKlaviyoClient(db, tenantId, process.env, 15_000)
      if (!('error' in live) && live.client.setWelcomeFlowStatus)
        setStatus = live.client.setWelcomeFlowStatus.bind(live.client)
    }
    const failed = await retire(db, tenantId, targets, setStatus)
    for (const r of targets) flowCache.delete(`${tenantId}:${r.list}`)
    return failed
  } catch (error) {
    logger.warn('popups.welcome_retire_failed', {
      error: error instanceof Error ? error.message : 'unknown'
    })
    return []
  }
}

/** What the monitor found for GROS's welcome email of a list and code. */
export type WelcomeCheck = 'live' | 'off' | 'none' | 'unknown'

/**
 * POP-AUTO-104: the monitor's check of GROS's own welcome email for the
 * list and code the live popup uses (read only in Klaviyo). A GROS flow
 * for them that is only a draft or was retired is `off` (it sends nothing,
 * whatever the live popup says). One GROS turned on (or found off before)
 * is read in Klaviyo: found off or deleted, it is recorded as off; turned
 * on again there, as live. Runs as the server (worker). Never throws.
 */
export async function checkWelcomeFlow(
  db: Db,
  tenantId: string,
  listId: string,
  code: string
): Promise<WelcomeCheck> {
  try {
    const mine = (await rows(db, tenantId, listId)).find(
      (r) => r.code === code && !!r.flowId
    )
    if (!mine?.flowId) return 'none'
    if (mine.state === 'draft' || mine.state === 'retired') return 'off'
    if (mine.state !== 'live' && mine.state !== 'off') return 'none'
    const live = await liveKlaviyoClient(
      db,
      tenantId,
      process.env,
      undefined,
      'worker'
    )
    if ('error' in live) return 'unknown'
    let on: boolean
    try {
      const read = (await live.client.get(
        `${flowPath(mine.flowId)}?fields[flow]=status,archived`,
        'flows:read'
      )) as {
        data?: { attributes?: { status?: string; archived?: boolean } }
      } | null
      const a = read?.data?.attributes
      if (!a || typeof a.status !== 'string') return 'unknown'
      on = a.status === 'live' && a.archived !== true
    } catch (error) {
      // Deleted in Klaviyo: it sends nothing.
      if (
        error instanceof KlaviyoError &&
        error.kind === 'rejected' &&
        error.details.status === 404
      )
        on = false
      else return 'unknown'
    }
    const now = on ? 'live' : 'off'
    if (now !== mine.state) {
      const { error } = await untyped(db).rpc('mark_popup_welcome_flow', {
        t: tenantId,
        list: listId,
        code,
        flow: mine.flowId,
        state: now
      })
      if (error)
        logger.warn('popups.welcome_check_not_recorded', { code: error.code })
    }
    return now
  } catch (error) {
    logger.warn('popups.welcome_check_failed', {
      error: error instanceof Error ? error.message : 'unknown'
    })
    return 'unknown'
  }
}
