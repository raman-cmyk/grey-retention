import 'server-only'
import { logger } from '@/lib/logger'
import { publishPayload } from './build'
import { parseContent, sendsCodeByEmail, type PopupContent } from './content'
import { approvedCodes, readVersion, untyped } from './data'
import type { Db } from './lists'
import type { WelcomeState } from './welcome-email'

/**
 * POP-AUTO-104: live monitoring. Each scheduled run looks at every live
 * popup and, when something is wrong, tells the store's team (a notice in
 * GROS) and takes the safe action. Pure rules (`monitorPlan`) and a runner
 * that carries them out through service-only database commands, each of
 * which checks the state again (a repeated run changes nothing twice).
 */

export type AlertKind =
  'not_showing' | 'no_signups' | 'offer_ended' | 'welcome_off'
export type AlertAction = 'none' | 'test_stopped' | 'reverted' | 'paused'

export type Signals = {
  publishedAt: string | null
  /** Views in the last 24 hours. */
  viewsDay: number
  /** Views and sign-ups of the version live now. */
  viewsRevision: number
  signupsRevision: number
}

/** No views this long after going live: the popup is not showing. */
export const quietHours = 24
/** This many views of the live version with no sign-up: something is wrong. */
export const noSignupViews = 300

export type MonitorInput = {
  name: string
  signals: Signals
  /** The live code is still approved (null: the popup offers no code). */
  offerApproved: boolean | null
  code: string | null
  /** The welcome email's state, when the code goes by email (null: not read). */
  welcome: WelcomeState | null
  testRunning: boolean
  /** The live version is a change GROS made (a won test). */
  grosChange: boolean
}

export type MonitorPlan = {
  raise: { kind: AlertKind; action: AlertAction; message: string }[]
  resolve: AlertKind[]
  /** Safe actions, in order. */
  pause: boolean
  stopTest: boolean
  revert: boolean
}

export function monitorPlan(
  input: MonitorInput,
  now = new Date()
): MonitorPlan {
  const plan: MonitorPlan = {
    raise: [],
    resolve: [],
    pause: false,
    stopTest: false,
    revert: false
  }
  const name = `“${input.name}”`
  // The offer ended: pause first, nothing else matters while it is off.
  if (input.offerApproved === false) {
    plan.pause = true
    plan.stopTest = input.testRunning
    plan.raise.push({
      kind: 'offer_ended',
      action: 'paused',
      message: `GROS paused ${name}: its code${input.code ? ` ${input.code}` : ''} is no longer active or is above your max discount. Add an active code, then go live again.`
    })
    return plan
  }
  plan.resolve.push('offer_ended')

  const s = input.signals
  const liveHours = s.publishedAt
    ? (now.getTime() - new Date(s.publishedAt).getTime()) / 3_600_000
    : 0
  if (liveHours >= quietHours && s.viewsDay === 0)
    plan.raise.push({
      kind: 'not_showing',
      action: 'none',
      message: `Your popup ${name} isn’t showing on your store: no visitor saw it in the last 24 hours. Check that the GROS line is in your theme (open the popup and follow “Add this one line”) and that your website address is right.`
    })
  else if (s.viewsDay > 0) plan.resolve.push('not_showing')

  if (s.viewsRevision >= noSignupViews && s.signupsRevision === 0) {
    plan.stopTest = input.testRunning
    plan.revert = input.grosChange
    plan.raise.push(
      input.grosChange
        ? {
            kind: 'no_signups',
            action: 'reverted',
            message: `${name} got views but no sign-ups after GROS’s last change, so GROS put back the version that worked.`
          }
        : {
            kind: 'no_signups',
            action: input.testRunning ? 'test_stopped' : 'none',
            message: `${name} gets views but no sign-ups${input.testRunning ? ', so GROS stopped its test' : ''}. Check that the sign-up form works on your store.`
          }
    )
  } else if (s.signupsRevision > 0) plan.resolve.push('no_signups')

  const w = input.welcome
  if (w && w.state !== 'unknown') {
    if (w.state === 'live') plan.resolve.push('welcome_off')
    else
      plan.raise.push({
        kind: 'welcome_off',
        action: 'none',
        message: `The welcome email for ${name} is not on, so visitors don’t get their code. Open the popup to turn it on.`
      })
  }
  return plan
}

export type MonitorResult = { checked: number; alerts: number; actions: number }

/** Reads the welcome email's state (Klaviyo); injectable for tests. */
export type WelcomeReader = (
  db: Db,
  tenantId: string,
  listId: string
) => Promise<WelcomeState>

type LivePopup = {
  id: string
  tenant_id: string
  name: string
  revision: number
  published_revision: number
  published_payload: {
    claimsDiscount?: boolean
    reward?: { codeId?: string; code?: string } | null
  } | null
  content: unknown
  template_id: string
  template_version: number
}

async function brandName(db: Db, tenantId: string) {
  const { data } = await untyped(db)
    .from('brand_profiles')
    .select('brand_name')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  return String(data?.brand_name ?? '').trim() || 'our store'
}

export async function runPopupMonitor(
  db: Db,
  options: { deadline: number; now?: Date; welcome?: WelcomeReader | null }
): Promise<MonitorResult> {
  const result: MonitorResult = { checked: 0, alerts: 0, actions: 0 }
  const now = options.now ?? new Date()
  try {
    const live = await untyped(db)
      .from('brand_popups')
      .select(
        'id,tenant_id,name,revision,published_revision,published_payload,content,template_id,template_version'
      )
      .eq('status', 'published')
      .limit(200)
    if (live.error) throw new Error(live.error.message ?? 'live popups')
    for (const popup of (live.data ?? []) as unknown as LivePopup[]) {
      if (Date.now() > options.deadline) break
      result.checked++
      const signals = await untyped(db).rpc('popup_monitor_signals', {
        popup: popup.id
      })
      if (signals.error || !signals.data) continue
      const sig = signals.data as Record<string, unknown>
      const content: PopupContent = parseContent(popup.content).content
      const reward = popup.published_payload?.reward ?? null
      const claims = popup.published_payload?.claimsDiscount === true
      let offerApproved: boolean | null = null
      if (claims && reward?.codeId) {
        const { codes } = await approvedCodes(db, popup.tenant_id)
        offerApproved = codes.some((c) => c.id === reward.codeId)
      }
      const tests = await untyped(db)
        .from('popup_tests')
        .select('id,status,base_revision')
        .eq('popup_id', popup.id)
        .order('started_at', { ascending: false })
        .limit(20)
      const rows = tests.data ?? []
      const running = rows.find((t) => t.status === 'running')
      const promoted = rows.find(
        (t) =>
          t.status === 'won' &&
          Number(t.base_revision) === popup.published_revision - 1
      )
      const welcome =
        options.welcome && sendsCodeByEmail(content) && content.list
          ? await options
              .welcome(db, popup.tenant_id, content.list.id)
              .catch(() => null)
          : null
      const plan = monitorPlan(
        {
          name: popup.name,
          signals: {
            publishedAt: (sig.publishedAt as string | null) ?? null,
            viewsDay: Number(sig.viewsDay ?? 0),
            viewsRevision: Number(sig.viewsRevision ?? 0),
            signupsRevision: Number(sig.signupsRevision ?? 0)
          },
          offerApproved,
          code: reward?.code ?? null,
          welcome,
          testRunning: !!running,
          grosChange: !!promoted && popup.revision === popup.published_revision
        },
        now
      )
      if (plan.pause) {
        const paused = await untyped(db).rpc('pause_popup_for_safety', {
          t: popup.tenant_id,
          popup: popup.id
        })
        if (paused.data === true) result.actions++
      }
      if (plan.stopTest && running) {
        const stopped = await untyped(db).rpc('finish_popup_test', {
          test: running.id,
          status: 'stopped',
          counts: {},
          probability: null,
          lift: null,
          reason:
            'Visitors saw the popup but nobody signed up, so GROS stopped the test.'
        })
        if (stopped.data === true) result.actions++
      }
      if (plan.revert && promoted) {
        const before = await untyped(db)
          .from('brand_popup_revisions')
          .select('content,template_version')
          .eq('popup_id', popup.id)
          .eq('revision', popup.published_revision - 1)
          .maybeSingle()
        const version = await readVersion(
          db,
          popup.template_id,
          popup.template_version
        )
        if (before.data && version) {
          const old = parseContent(before.data.content).content
          const payload = publishPayload(
            version.compiled,
            old,
            await brandName(db, popup.tenant_id)
          )
          const reverted = await untyped(db).rpc('revert_popup_revision', {
            t: popup.tenant_id,
            popup: popup.id,
            expected: popup.published_revision,
            to_revision: popup.published_revision - 1,
            payload
          })
          if (reverted.data === true) result.actions++
        }
      }
      for (const alert of plan.raise) {
        const raised = await untyped(db).rpc('raise_popup_alert', {
          t: popup.tenant_id,
          popup: popup.id,
          alert_kind: alert.kind,
          alert_action: alert.action,
          words: alert.message
        })
        if (raised.data === true) result.alerts++
      }
      if (plan.resolve.length)
        await untyped(db).rpc('resolve_popup_alerts', {
          popup: popup.id,
          kinds: plan.resolve
        })
    }
  } catch (error) {
    logger.warn('popups.monitor_failed', {
      error: error instanceof Error ? error.message : 'unknown'
    })
  }
  return result
}
