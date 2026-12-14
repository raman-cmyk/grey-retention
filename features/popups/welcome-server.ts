import 'server-only'
import { logger } from '@/lib/logger'
import { KlaviyoError } from '@/lib/providers/klaviyo/client'
import {
  flowIdOf,
  flowPath,
  flowsTriggeredPath,
  triggeredFlowsOf,
  welcomeFlowName
} from '@/lib/providers/klaviyo/popup-setup'
import { untyped } from './data'
import { liveKlaviyoClient, type Db } from './lists'
import {
  welcomeEmailHtml,
  welcomeEmailText,
  welcomeFromFlows,
  type WelcomeEmail,
  type WelcomeState
} from './welcome-email'

/**
 * POP-AUTO-102 (owner decision 2): reading, making and turning on the
 * popup's welcome flow in the store's Klaviyo, through the typed client
 * only. Making happens only inside the owner's Go live; turning on only on
 * the owner's Turn on click, and only for a flow GROS made.
 */

type Ours = {
  flowId: string | null
  state: 'creating' | 'draft' | 'live' | 'failed'
  note: string
  code: string | null
}

async function ours(db: Db, tenantId: string, listId: string) {
  const { data, error } = await untyped(db)
    .from('popup_welcome_flows')
    .select('flow_id,state,note,code')
    .eq('tenant_id', tenantId)
    .eq('list_id', listId)
    .maybeSingle()
  if (error) throw new Error(error.message ?? 'welcome flows')
  return data
    ? ({
        flowId: (data.flow_id as string | null) ?? null,
        state: data.state as Ours['state'],
        note: String(data.note ?? ''),
        code: (data.code as string | null) ?? null
      } satisfies Ours)
    : null
}

/** A Klaviyo failure in the owner's words. */
export function welcomeFailureWords(error: unknown): string {
  const e = error instanceof KlaviyoError ? error : null
  switch (e?.kind) {
    case 'write_locked':
      return 'GROS cannot make your welcome email yet: Klaviyo changes are switched off for this account.'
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

/** Where the popup's welcome email stands. Never throws. */
export async function readWelcome(
  db: Db,
  tenantId: string,
  listId: string
): Promise<WelcomeState> {
  try {
    const own = await ours(db, tenantId, listId)
    if (own?.flowId && own.state === 'live')
      return {
        state: 'live',
        name: welcomeFlowName(own.code ?? ''),
        ours: true
      }
    if (own?.flowId && own.state === 'draft')
      return {
        state: 'draft',
        name: welcomeFlowName(own.code ?? ''),
        flowId: own.flowId
      }
    if (own?.state === 'failed') return { state: 'failed', note: own.note }
    const live = await liveKlaviyoClient(db, tenantId)
    if ('error' in live) return { state: 'unknown', note: live.error }
    const flows = triggeredFlowsOf(
      await live.client.get(flowsTriggeredPath(listId), 'flows:read')
    )
    return welcomeFromFlows(flows)
  } catch (error) {
    logger.warn('popups.welcome_read_failed', {
      kind: error instanceof KlaviyoError ? error.kind : 'unknown'
    })
    return { state: 'unknown', note: 'Your Klaviyo flows could not be read.' }
  }
}

/**
 * At Go live: when the popup sends its code by email and the list has no
 * flow, make the draft flow (template, then flow). Once per list. Returns
 * the state after, or the reason it could not be made.
 */
export async function ensureWelcomeFlow(
  db: Db,
  tenantId: string,
  listId: string,
  email: WelcomeEmail
): Promise<WelcomeState> {
  const now = await readWelcome(db, tenantId, listId)
  if (now.state !== 'missing' && now.state !== 'failed') return now
  const live = await liveKlaviyoClient(db, tenantId, process.env, 15_000)
  if ('error' in live) return { state: 'unknown', note: live.error }
  const claim = await untyped(db).rpc('claim_popup_welcome_flow', {
    t: tenantId,
    list: listId,
    code: email.code
  })
  if (claim.error)
    return { state: 'unknown', note: 'Your welcome email could not be set up.' }
  // Another Go live is making it right now.
  if (claim.data !== true) return readWelcome(db, tenantId, listId)
  const record = (
    state: 'draft' | 'failed',
    flow: string | null,
    template: string | null,
    note: string
  ) =>
    untyped(db).rpc('set_popup_welcome_flow', {
      t: tenantId,
      list: listId,
      flow,
      template,
      state,
      note
    })
  let templateId: string | null = null
  try {
    const made = (await live.client.write(
      'POST',
      '/api/templates',
      {
        data: {
          type: 'template',
          attributes: {
            name: `${welcomeFlowName(email.code)} email`.slice(0, 120),
            editor_type: 'CODE',
            html: welcomeEmailHtml(email),
            text: welcomeEmailText(email)
          }
        }
      },
      'templates:write'
    )) as { data?: { id?: unknown } } | null
    templateId =
      typeof made?.data?.id === 'string' &&
      /^[A-Za-z0-9_-]{1,64}$/.test(made.data.id)
        ? made.data.id
        : null
    if (!templateId || !live.client.createWelcomeFlow)
      throw new KlaviyoError('invalid_response', { endpoint: '/api/templates' })
    const flowId = flowIdOf(
      await live.client.createWelcomeFlow({
        listId,
        templateId,
        code: email.code,
        percent: email.percent
      })
    )
    if (!flowId)
      throw new KlaviyoError('invalid_response', { endpoint: '/api/flows' })
    await record('draft', flowId, templateId, '')
    return { state: 'draft', name: welcomeFlowName(email.code), flowId }
  } catch (error) {
    logger.warn('popups.welcome_create_failed', {
      kind: error instanceof KlaviyoError ? error.kind : 'unknown'
    })
    const note = welcomeFailureWords(error)
    await record('failed', null, templateId, note)
    return { state: 'failed', note }
  }
}

/** The owner's Turn on: only GROS's own draft flow for this list. */
export async function turnOnWelcome(
  db: Db,
  tenantId: string,
  listId: string
): Promise<{ ok: true } | { error: string }> {
  const own = await ours(db, tenantId, listId).catch(() => null)
  if (!own?.flowId || own.state !== 'draft')
    return {
      error: 'There is no welcome email from GROS to turn on. Reload the page.'
    }
  const live = await liveKlaviyoClient(db, tenantId, process.env, 15_000)
  if ('error' in live) return { error: live.error }
  try {
    if (!live.client.setWelcomeFlowLive)
      throw new KlaviyoError('invalid_response', { endpoint: '/api/flows' })
    await live.client.setWelcomeFlowLive(own.flowId)
    const read = (await live.client.get(
      `${flowPath(own.flowId)}?fields[flow]=status`,
      'flows:read'
    )) as { data?: { attributes?: { status?: string } } } | null
    if (read?.data?.attributes?.status !== 'live')
      return {
        error:
          'Klaviyo has not confirmed the welcome email is on. Check it in Klaviyo.'
      }
    const { error } = await untyped(db).rpc('set_popup_welcome_flow', {
      t: tenantId,
      list: listId,
      flow: own.flowId,
      template: null,
      state: 'live',
      note: ''
    })
    if (error) logger.warn('popups.welcome_not_recorded', { code: error.code })
    return { ok: true }
  } catch (error) {
    logger.warn('popups.welcome_turn_on_failed', {
      kind: error instanceof KlaviyoError ? error.kind : 'unknown'
    })
    const e = error instanceof KlaviyoError ? error : null
    return {
      error:
        e?.kind === 'write_locked'
          ? 'GROS cannot turn it on yet: Klaviyo changes are switched off for this account.'
          : welcomeFailureWords(error).replace('make', 'turn on')
    }
  }
}
