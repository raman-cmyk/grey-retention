import { smsTable } from './sms-drafts'
import { deliveryDb } from './delivery-store'
import { deliveryStatus } from './delivery-status'
import { setupTable } from './setup-store'
import {
  setupInputSchema,
  setupMessages,
  setupResultSchema
} from './setup-contract'
import { setupReference } from './setup-reference'
import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import type { Database } from '@/lib/supabase/database.types'
import { createClient } from '@/lib/supabase/server'
import { storeToday } from '@/features/strategy/load'
import {
  readClosedDays,
  type ClosedDays
} from '@/features/holidays/closed-days'
import { planningKeyDates } from '@/features/holidays/key-dates'
import { builtEmail } from '@/features/email-build/build'
import { htmlToText } from '@/features/email-generation/html'
import { originalPreviewHtml } from '@/features/inbox/original-preview-html'
import { localDateTime } from '@/lib/local-time'
import { shortTitle } from '@/lib/plain-subject'
import { mostClickedSection, numbers } from '@/features/results/read-model'
import type { StoredClick, StoredResult } from '@/features/results/sync'
import { workPreview } from './work-preview'
import { readKlaviyoHistory } from '@/features/onboarding/history/read'
import { observerAllowed } from '@/features/inbox/observer-access'
import { maxAgeDays } from '@/features/studio/reference'
import { originalPreviews } from '@/features/inbox/original-previews'
import { engagedAudiences } from '@/features/email-replica/campaign-checks'
import { campaignTable } from '@/features/email-replica/campaign-store'
import { referenceCampaignSchema } from '@/features/email-replica/campaign-contract'
import { previewFooterTags } from '@/features/blocks/klaviyo-tags'
import { monthValue, type CampaignCard } from './contracts'
import { moveTable } from './move-store'
import { applyMoves } from './move-cards'
import { deletedInKlaviyo, removalDb } from './removal-store'
import {
  calendarPlans,
  monthChatWords,
  type StackedPlans,
  type WaitingPlan
} from './plan-approval'
import {
  readMirrorCampaigns,
  readMirrorSync
} from '@/features/klaviyo-mirror/read'
import { plainSubject } from '@/lib/plain-subject'
import { klaviyoOnlyCards } from '@/features/klaviyo-mirror/cards'
import { applyEmailLooks } from '@/features/klaviyo-mirror/looks'

/** KLV-MIRROR: when Klaviyo campaigns were last pulled (the toolbar pill). */
export type KlaviyoSyncView = {
  pulledAt: string | null
  state: 'ready' | 'paused' | 'failed' | null
}

/** Deleted in Klaviyo, so deleted here too; shown until the owner closes it. */
export type DeletedInKlaviyo = {
  id: string
  title: string
  date: string | null
}

export async function campaignPageData(
  context: ClientRequestContext,
  rawMonth: unknown,
  withReferences = false
) {
  const today = storeToday(context.timezone)
  const month = monthValue(rawMonth, today)
  const db = await createClient()
  const base = {
    today,
    month,
    timezone: context.timezone,
    owner: context.tenantRole === 'owner',
    // Browser recovery must never cross a workspace or signed-in owner.
    ...({ sessionScope: `${context.tenantId}:${context.userId}` } as {
      sessionScope?: string
    })
  }
  if (!db || process.env.AUTH_MODE === 'demo')
    return {
      ...base,
      cards: [] as CampaignCard[],
      holidays: null,
      closed: null as ClosedDays[] | null,
      klaviyoSync: null as KlaviyoSyncView | null,
      deletedInKlaviyo: [] as DeletedInKlaviyo[],
      waitingPlans: [] as WaitingPlan[],
      stackedPlans: [] as StackedPlans[],
      audiences: [] as { id: string; label: string }[],
      references: [],
      error: 'Sign in to read your saved campaigns.'
    }
  const [{ view }, closed] = await Promise.all([
    campaignCalendar(db, context, [month], { withReferences }),
    // For the days the page suggests by itself; null when unreadable.
    readClosedDays(db, context.tenantId, today).catch(() => null)
  ])
  return { ...base, ...view, closed }
}

/** Newest plan messages read at once. */
const planMessages = 100

/**
 * GROS-SMART-001: the calendar's cards for some months, for the Campaigns
 * page (the member's own client) and for Ask GROS (the worker's client), so
 * both always say the same. `worker` is that service client: it has no row
 * rules, so plans kept only in a chat (read by the member's row rules alone)
 * are left out; every other private read names its owner here. With
 * `privateWork: false` (a chat that others can see) his own unfinished work is
 * not read at all. Whether a workspace email is scheduled is still read: a
 * scheduled email must never look unscheduled.
 */
export async function campaignCalendar(
  db: SupabaseClient<Database>,
  context: Pick<ClientRequestContext, 'tenantId' | 'userId' | 'timezone'>,
  months: readonly string[],
  options: {
    withReferences?: boolean
    worker?: boolean
    privateWork?: boolean
  } = {}
) {
  const { withReferences = false, worker = false, privateWork = true } = options
  const today = storeToday(context.timezone)
  const t = context.tenantId
  const [
    builds,
    runs,
    campaigns,
    works,
    referenceCampaigns,
    brand,
    subscriptions,
    savedPlans,
    owners,
    history,
    setups,
    submittedSms,
    hidden,
    removals,
    mirrorOpen,
    mirrorSync,
    moves
  ] = await Promise.all([
    db
      .from('email_builds')
      .select(
        'id,run_id,slot,state,email,sample_draft,created_at,klaviyo_campaign_id'
      )
      .eq('tenant_id', t)
      .order('created_at', { ascending: false })
      .limit(100),
    db
      .from('strategy_runs')
      .select('id,plan')
      .eq('tenant_id', t)
      .order('created_at', { ascending: false })
      .limit(50),
    db
      .from('campaigns')
      .select(
        'id,title,channel,planned_at,copy_revision,copy_state,delivery_state,synthetic'
      )
      .eq('tenant_id', t)
      .eq('synthetic', false)
      .is('superseded_by_plan', null)
      .order('planned_at', { ascending: false })
      .limit(100),
    privateWork
      ? db
          .from('gros_work_items')
          .select('id,conversation_id,proposal,status,updated_at')
          .eq('tenant_id', t)
          .eq('actor_id', context.userId)
          .order('updated_at', { ascending: false })
          .limit(60)
      : null,
    privateWork
      ? campaignTable(db)
          .select('*')
          .eq('tenant_id', t)
          .eq('actor_id', context.userId)
          // FLOW-102: an email of a flow is shown with its flow, under Flows.
          .is('checkpoint->journeyFlow', null)
          .order('updated_at', { ascending: false })
          .limit(60)
      : null,
    db
      .from('brand_profiles')
      .select('positioning')
      .eq('tenant_id', t)
      .maybeSingle(),
    db
      .from('competitor_subscriptions')
      .select('capture_id')
      .eq('tenant_id', t)
      .eq('active', true)
      .limit(50),
    worker
      ? null
      : db
          .from('chat_messages')
          .select('id,conversation_id,actor_id,created_at,body,evidence')
          .eq('tenant_id', t)
          .eq('role', 'assistant')
          .eq('synthetic', false)
          .like('body', '%"campaignUi"%')
          .order('created_at', { ascending: false })
          .limit(planMessages),
    // PLAN-APPROVE-001: a member's message is never an approval.
    worker
      ? null
      : db
          .from('tenant_memberships')
          .select('profile_id')
          .eq('tenant_id', t)
          .eq('role', 'owner')
          .eq('status', 'active'),
    readKlaviyoHistory(db, t).catch(() => null),
    privateWork
      ? setupTable(db)
          .select('id,input,timezone,state,result')
          .eq('tenant_id', t)
          .eq('actor_id', context.userId)
          .in('state', ['draft', 'submitted'])
          .order('updated_at', { ascending: false })
          .limit(60)
      : null,
    privateWork
      ? smsTable(db)
          .select('*')
          .eq('tenant_id', t)
          .eq('actor_id', context.userId)
          .order('send_at')
          .limit(300)
      : null,
    withReferences
      ? db.from('competitor_hidden').select('capture_id').eq('tenant_id', t)
      : null,
    removalDb(db)
      .from('campaign_list_removals')
      .select('card_id,state,provider_campaign_id,error,cancelled_schedule')
      .eq('tenant_id', t),
    // KLV-MIRROR: Klaviyo's own drafts, sends in progress and cancelled
    // ones (sent and scheduled come with the history).
    readMirrorCampaigns(db, t, ['draft', 'sending', 'cancelled']),
    readMirrorSync(db, t),
    // CAMP-MOVE-001: the days the owner moved campaigns to.
    moveTable(db)
      .select('card_id,kind,state,day,to_at,updated_at')
      .eq('tenant_id', t)
      .eq('actor_id', context.userId)
      .order('updated_at', { ascending: false })
      .limit(500)
  ])
  const syncedAt =
    [history?.readAt, mirrorSync?.pulled_at]
      .filter((v): v is string => !!v)
      .sort()
      .at(-1) ?? null
  const ids = (builds.data ?? []).map((b) => b.id)
  const cids = (campaigns.data ?? []).map((c) => c.id)
  const hiddenCaptures = new Set(
    (hidden?.data ?? []).map((row) => row.capture_id)
  )
  const captures = (subscriptions.data ?? [])
    .map((s) => s.capture_id)
    .filter((id) => !hiddenCaptures.has(id))
  const [synced, content, holidays, refs, deliveries] = await Promise.all([
    ids.length
      ? db
          .from('klaviyo_email_results')
          .select(
            'build_id,status,scheduled_for,sent_at,results,clicks,checked_at,sample'
          )
          .eq('tenant_id', t)
          .in('build_id', ids)
      : null,
    cids.length
      ? db
          .from('campaign_content')
          .select('campaign_id,revision,subject,body')
          .eq('tenant_id', t)
          .in('campaign_id', cids)
          .order('revision', { ascending: false })
          .limit(300)
      : null,
    worker
      ? null
      : planningKeyDates(db, {
          tenantId: t,
          timezone: context.timezone,
          from: `${months[0]}-01`,
          days: 62,
          industry: brand.data?.positioning ?? ''
        }),
    captures.length && withReferences && !hidden?.error
      ? db
          .from('competitor_emails')
          .select('id,subject,safe_html,inbox_message_id,synthetic')
          .in('capture_id', captures)
          .is('removed_at', null)
          .eq('synthetic', false)
          .gte(
            'received_at',
            new Date(Date.now() - maxAgeDays * 86400000).toISOString()
          )
          .order('received_at', { ascending: false })
          .limit(9)
      : null,
    deliveryDb(db)
      .from('build_delivery_jobs')
      .select('build_id,intent,state,send_at,progress')
      .eq('tenant_id', t)
      .eq('actor_id', context.userId)
      .in(
        'build_id',
        ids.length ? ids : ['00000000-0000-0000-0000-000000000000']
      )
  ])
  const cards: CampaignCard[] = []
  const plans = new Map((runs.data ?? []).map((r) => [r.id, r.plan]))
  const seen = new Set<string>()
  for (const b of builds.data ?? []) {
    const key = `${b.run_id}:${b.slot}`
    if (seen.has(key) || b.sample_draft) continue
    seen.add(key)
    const email = builtEmail.safeParse(b.email)
    if (email.success && email.data.sample) continue
    const plan = plans.get(b.run_id) as
      | {
          slots?: {
            date?: string
            time?: string
            title?: string
            angle?: string
            format?: string
          }[]
        }
      | undefined
    const slot = plan?.slots?.[b.slot]
    const state = synced?.data?.find((s) => s.build_id === b.id && !s.sample)
    const job = deliveries.data?.find((d) => d.build_id === b.id)
    const delivery = deliveryStatus(state, job)
    const actualLocal = delivery.at
      ? localDateTime(delivery.at, context.timezone)
      : null
    const totals =
      state?.status === 'sent' && Array.isArray(state.results)
        ? numbers(state.results as unknown as StoredResult[])
        : null
    cards.push({
      id: b.id,
      title: email.success
        ? email.data.name
        : (slot?.title ?? shortTitle(slot?.angle ?? 'Campaign in progress')),
      brief: email.success ? undefined : slot?.angle,
      channel:
        (email.success && email.data.text) || slot?.format === 'text'
          ? 'email_text'
          : 'email_design',
      state:
        delivery.at || delivery.state === 'sent'
          ? delivery.state
          : b.state === 'failed'
            ? 'failed'
            : b.state === 'drafted'
              ? 'ready'
              : 'working',
      statusLabel: delivery.label,
      date: actualLocal?.slice(0, 10) ?? slot?.date ?? null,
      time: actualLocal?.slice(11, 16) ?? slot?.time ?? null,
      subject: email.success ? email.data.subject : null,
      html: email.success ? originalPreviewHtml(email.data.html) : null,
      setupTitle: slot?.title,
      text: email.success
        ? (email.data.text ?? htmlToText(email.data.html))
        : null,
      href: `/plan/email/${b.id}`,
      removal: { kind: 'build' },
      // Only a written email that waits, or one GROS itself scheduled.
      move:
        delivery.state === 'sent' || b.state !== 'drafted'
          ? undefined
          : job?.state === 'scheduled'
            ? { kind: 'build', live: true }
            : (job ? ['ready', 'blocked'].includes(job.state) : !delivery.at)
              ? { kind: 'build', live: false }
              : undefined,
      klaviyoCampaignId: b.klaviyo_campaign_id ?? undefined,
      ...(email.success
        ? {
            previewText: email.data.preheader,
            uses: {
              productIds: email.data.productIds,
              offerCode: email.data.code
            },
            audienceLabel: history?.live
              ? history.history.audiences.find(
                  (a) => a.id === email.data.audienceId
                )?.name
              : undefined
          }
        : {}),
      ...(totals
        ? {
            results: {
              ...totals,
              currency: history?.live ? history.history.currency : null,
              readAt: state?.checked_at ?? null,
              topSection: Array.isArray(state?.clicks)
                ? mostClickedSection(state.clicks as unknown as StoredClick[])
                    ?.block
                : undefined
            }
          }
        : {})
    })
  }
  for (const c of campaigns.data ?? []) {
    const copy = content?.data?.find(
      (x) => x.campaign_id === c.id && x.revision === c.copy_revision
    )
    const local = localDateTime(c.planned_at, context.timezone)
    cards.push({
      id: c.id,
      title: c.title,
      channel: c.channel === 'email_text' ? 'email_text' : 'email_design',
      state:
        c.delivery_state === 'sent' || c.delivery_state === 'scheduled'
          ? c.delivery_state
          : c.copy_state === 'writing'
            ? 'working'
            : copy?.body
              ? 'ready'
              : 'draft',
      date: local.slice(0, 10),
      time: local.slice(11, 16),
      subject: copy?.subject ?? null,
      html: null,
      text: copy?.body ?? null,
      href: `/plan/draft/${c.id}`,
      removal: { kind: 'campaign' }
    })
  }
  const latestPlan = z
    .object({
      sample: z.boolean().optional(),
      slots: z
        .array(
          z.object({
            date: z.iso.date(),
            time: z.string(),
            title: z.string().optional(),
            angle: z.string(),
            format: z.enum(['text', 'designed']).optional()
          })
        )
        .max(20)
    })
    .safeParse(runs.data?.[0]?.plan)
  if (latestPlan.success && !latestPlan.data.sample) {
    for (const [index, slot] of latestPlan.data.slots.entries()) {
      if (seen.has(`${runs.data![0]!.id}:${index}`)) continue
      cards.push({
        id: `strategy-${runs.data![0]!.id}-${index}`,
        title: slot.title ?? shortTitle(slot.angle),
        brief: slot.angle,
        channel: slot.format === 'text' ? 'email_text' : 'email_design',
        state: 'draft',
        date: slot.date,
        time: slot.time,
        subject: null,
        html: null,
        text: null,
        href: '/plan/strategy'
      })
    }
  }
  for (const w of works?.data ?? []) {
    const preview = workPreview(w.proposal)
    if (!preview) continue
    cards.push({
      id: w.id,
      ...preview,
      state: ['queued', 'running'].includes(w.status) ? 'working' : 'draft',
      time: null,
      href: `/gros/work/${w.id}`,
      chat: w.conversation_id
    })
  }
  for (const raw of referenceCampaigns?.data ?? []) {
    const parsed = referenceCampaignSchema.safeParse(raw)
    if (!parsed.success) continue
    const c = parsed.data
    const setup = setupReference(c.checkpoint)
    const date = c.send_at
      ? localDateTime(c.send_at, c.timezone).slice(0, 10)
      : c.edits?.date || setup?.date || null
    cards.push({
      id: c.id,
      title:
        c.edits?.subject ||
        c.draft?.subject ||
        setup?.title ||
        'Your reference design',
      channel: 'email_design',
      state:
        c.state === 'scheduled'
          ? 'scheduled'
          : ['failed', 'unknown'].includes(c.state)
            ? 'failed'
            : c.state === 'ready'
              ? 'draft'
              : 'working',
      statusLabel:
        c.state === 'pulling_back'
          ? 'Pulling back'
          : ['pushing', 'scheduling'].includes(c.state)
            ? 'Checking schedule'
            : c.state === 'unknown'
              ? !c.draft &&
                !['delivery', 'scheduleStarted', 'pullbackStarted'].some(
                  (key) => key in (c.checkpoint ?? {})
                )
                ? 'Design stopped'
                : 'Check provider status'
              : undefined,
      date,
      time: c.send_at
        ? localDateTime(c.send_at, c.timezone).slice(11)
        : (c.edits?.time ?? setup?.time ?? null),
      subject: c.edits?.subject ?? c.draft?.subject ?? null,
      html: c.draft
        ? originalPreviewHtml(previewFooterTags(c.draft.html, null))
        : null,
      text: null,
      href: `/campaign-design/${c.id}`,
      referenceCampaign: c.id,
      removal: { kind: 'reference' },
      move:
        c.state === 'scheduled'
          ? { kind: 'reference', live: true }
          : c.state === 'ready' && c.draft
            ? { kind: 'reference', live: false }
            : undefined,
      referenceDesign: c.reference_id,
      audienceLabel: setup?.audience.label,
      previewText: c.edits?.preview ?? c.draft?.preview,
      ...(setup
        ? {
            setupTitle: setup.title,
            uses: {
              productIds: setup.products.map((p) => p.id),
              offerCode: setup.offer?.code ?? null
            }
          }
        : {}),
      klaviyoCampaignId: z
        .object({ campaignId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) })
        .safeParse(c.checkpoint.delivery).data?.campaignId
    })
  }
  for (const sms of submittedSms?.data ?? []) {
    const local = localDateTime(sms.send_at, context.timezone)
    cards.push({
      id: sms.id,
      title: sms.title,
      channel: 'sms',
      state:
        sms.klaviyo_draft_attempt && !sms.klaviyo_campaign_id
          ? 'working'
          : 'draft',
      statusLabel: sms.klaviyo_campaign_id
        ? 'Klaviyo draft created'
        : sms.klaviyo_draft_attempt
          ? 'Checking Klaviyo draft'
          : 'Planned SMS',
      date: local.slice(0, 10),
      time: local.slice(11, 16),
      subject: null,
      html: null,
      text: sms.body || 'Add SMS copy in the saved setup.',
      href: '/plan',
      ...(sms.klaviyo_draft_attempt || sms.klaviyo_campaign_id
        ? {}
        : { move: { kind: 'sms' as const, live: false } }),
      setupId: sms.setup_id
    })
  }
  for (const row of setups?.data ?? []) {
    const parsed = setupInputSchema.safeParse(row.input)
    if (!parsed.success) continue
    if (row.state === 'submitted' && parsed.data.conversation) {
      const result = setupResultSchema.safeParse(row.result)
      for (const job of result.data?.jobs ?? []) {
        const card = cards.find((card) => card.id === job.id)
        if (card) card.setupId = row.id
      }
    }
    if (row.state === 'draft') {
      if (parsed.data.conversation)
        cards.push({
          id: `setup-${row.id}`,
          title: parsed.data.title,
          channel: parsed.data.channel,
          state: 'draft',
          date: parsed.data.date,
          time: parsed.data.time,
          subject: null,
          html: null,
          text: parsed.data.brief,
          href: '/plan',
          setupId: row.id
        })
      continue
    }
    try {
      for (const message of setupMessages(
        parsed.data,
        row.timezone,
        -Infinity
      )) {
        if (
          message.skipped ||
          message.channel !== 'sms' ||
          submittedSms?.data?.some(
            (s) => s.setup_id === row.id && s.position === message.index
          )
        )
          continue
        cards.push({
          id: `setup-${row.id}-${message.index}`,
          title: message.title,
          channel: 'sms',
          state: 'draft',
          date: message.date,
          time: message.time,
          subject: null,
          html: null,
          text: message.reason,
          href: '/plan',
          setupId: row.id
        })
      }
    } catch {
      /* Older unsupported setups cannot produce campaign rows. */
    }
  }
  // CAMP-MONTH-001: an email of a plan that was made is its own card now.
  const madeOf = new Set(
    (setups?.data ?? []).flatMap((row) => {
      const input = setupInputSchema.safeParse(row.input).data
      return row.state === 'submitted' && input?.mode === 'single'
        ? [`${input.date}|${input.title}`]
        : []
    })
  )
  // Every change of a plan is a new message: a busy month must not push the
  // plans of other chats off the calendar.
  if (savedPlans?.data?.length === planMessages) {
    const known = [...new Set(savedPlans.data.map((m) => m.conversation_id))]
    const rest = await db
      .from('chat_messages')
      .select('id,conversation_id,actor_id,created_at,body,evidence')
      .eq('tenant_id', t)
      .eq('role', 'assistant')
      .eq('synthetic', false)
      .like('body', '%"campaignUi"%')
      .not('conversation_id', 'in', `(${known.join(',')})`)
      .order('created_at', { ascending: false })
      .limit(planMessages)
    savedPlans.data.push(...(rest.data ?? []))
  }
  const planChats = [
    ...new Set(savedPlans?.data?.map((m) => m.conversation_id))
  ]
  const monthChats = planChats.length
    ? await db
        .from('chat_messages')
        .select('conversation_id')
        .eq('tenant_id', t)
        .eq('role', 'user')
        .in('conversation_id', planChats)
        .like('body', `%${monthChatWords}%`)
    : null
  const wholeMonths = new Set(monthChats?.data?.map((m) => m.conversation_id))
  const {
    plans: approvedPlans,
    waiting,
    stacked
  } = calendarPlans(
    savedPlans?.data ?? [],
    new Set(owners?.data?.map((o) => o.profile_id)),
    wholeMonths
  )
  for (const { message, chat, campaigns: ideas } of approvedPlans)
    for (const { campaign: planned, index } of ideas) {
      if (
        cards.some(
          (c) =>
            c.chat === chat &&
            c.title === planned.title &&
            c.date === planned.date
        )
      )
        continue
      cards.push({
        id: `${message}-${index}`,
        title: planned.title,
        channel: planned.channel,
        state: 'draft',
        date: planned.date,
        time: null,
        subject: null,
        html: null,
        text: null,
        href: `/gros?chat=${chat}`,
        chat,
        planned: planned.date,
        move: { kind: 'plan', live: false }
      })
    }
  if (history?.live) {
    const mapped = new Map(
      cards.flatMap((c) =>
        c.klaviyoCampaignId ? [[c.klaviyoCampaignId, c] as const] : []
      )
    )
    const sentIds = new Set<string>()
    for (const email of history.history.sent ?? []) {
      if (email.campaignId && sentIds.has(email.campaignId)) continue
      if (email.campaignId) sentIds.add(email.campaignId)
      const local = localDateTime(
        email.sentAt,
        email.strategy === 'local' ? 'UTC' : context.timezone
      )
      const existing = email.campaignId
        ? mapped.get(email.campaignId)
        : undefined
      const results = {
        currency: history.history.currency,
        revenue: email.revenue,
        orders: email.orders,
        openRate: email.openRate,
        clickRate: email.clickRate,
        recipients: email.recipients,
        readAt: syncedAt
      }
      if (existing) {
        existing.state = 'sent'
        existing.statusLabel = undefined
        existing.date = local.slice(0, 10)
        existing.time = local.slice(11, 16)
        existing.results ??= results
        existing.klaviyoMessageId = email.id
        // Sent campaigns use the read-only campaign preview, never the editable reference modal.
        existing.referenceCampaign = undefined
        existing.removal = undefined
        existing.move = undefined
        continue
      }
      if (!months.includes(local.slice(0, 7))) continue
      cards.push({
        id: `klaviyo-sent-${email.id}`,
        title: plainSubject(email.name ?? email.subject ?? 'Klaviyo campaign'),
        channel: 'email_design',
        formatUnknown: true,
        state: 'sent',
        date: local.slice(0, 10),
        time: local.slice(11, 16),
        subject: email.subject,
        html: null,
        text: null,
        previewText: email.preview ?? undefined,
        klaviyoMessageId: email.id,
        href: email.campaignId
          ? `/results/campaigns/${encodeURIComponent(email.campaignId)}`
          : '/results',
        klaviyoCampaignId: email.campaignId ?? undefined,
        results
      })
    }
    for (const email of history.history.scheduled) {
      if (email.campaignId && sentIds.has(email.campaignId)) continue
      const existing = email.campaignId
        ? mapped.get(email.campaignId)
        : undefined
      if (existing) {
        const job = deliveries.data?.find(
          (entry) => entry.build_id === existing.id
        )
        if (
          existing.state === 'sent' ||
          job?.intent === 'pullback' ||
          existing.statusLabel === 'Pulling back'
        )
          continue
        if (existing.state !== 'scheduled') {
          existing.state = 'scheduled'
          existing.removal = { kind: 'provider', message: email.id }
          // Scheduled in Klaviyo by hand: its real time is the one there.
          const at = localDateTime(email.sendAt, context.timezone)
          existing.date = at.slice(0, 10)
          existing.time = at.slice(11, 16)
          existing.klaviyoMessageId ??= email.id
          existing.move = { kind: 'provider', live: true }
        } else if (
          existing.removal?.kind === 'build' &&
          job?.state !== 'scheduled'
        ) {
          existing.removal = { kind: 'provider', message: email.id }
        }
        continue
      }
      const local = localDateTime(email.sendAt, context.timezone)
      cards.push({
        id: `klaviyo-${email.id}`,
        // The name Klaviyo lists it by, so the owner can find it there.
        title: email.name ?? email.subject ?? 'Klaviyo campaign',
        channel: 'email_design',
        formatUnknown: true,
        state: 'scheduled',
        date: local.slice(0, 10),
        time: local.slice(11, 16),
        subject: email.subject,
        html: null,
        text: null,
        klaviyoCampaignId: email.campaignId ?? undefined,
        klaviyoMessageId: email.id,
        removal: email.campaignId
          ? { kind: 'provider', message: email.id }
          : undefined,
        move: email.campaignId ? { kind: 'provider', live: true } : undefined,
        href: email.campaignId
          ? `https://www.klaviyo.com/campaign/${encodeURIComponent(email.campaignId)}/wizard`
          : 'https://www.klaviyo.com/campaigns'
      })
    }
  }
  const known = new Set(
    cards.flatMap((c) => (c.klaviyoCampaignId ? [c.klaviyoCampaignId] : []))
  )
  for (const month of months)
    cards.push(
      ...klaviyoOnlyCards(mirrorOpen, {
        month,
        timezone: context.timezone,
        today,
        known
      })
    )
  await applyEmailLooks(db, t, cards)
  applyMoves(cards, moves.data ?? [], {
    timezone: context.timezone,
    syncedAt
  })
  // On the day he moved it to: that is the day its email was made for.
  for (let i = cards.length - 1; i >= 0; i--) {
    const card = cards[i]!
    if (card.move?.kind === 'plan' && madeOf.has(`${card.date}|${card.title}`))
      cards.splice(i, 1)
  }
  let referencesUnavailable = false
  const allowedReferences = await observerAllowed(refs?.data ?? []).catch(
    () => {
      referencesUnavailable = true
      return []
    }
  )
  const originals = await originalPreviews(allowedReferences).catch(
    () => new Map()
  )
  const errors =
    referencesUnavailable ||
    [
      builds,
      runs,
      campaigns,
      works,
      referenceCampaigns,
      brand,
      subscriptions,
      synced,
      content,
      refs,
      savedPlans,
      setups,
      submittedSms,
      hidden,
      deliveries,
      removals,
      moves
    ].some((r) => r?.error)
  const gone: DeletedInKlaviyo[] = []
  const view = {
    deletedInKlaviyo: gone,
    stackedPlans: stacked,
    waitingPlans: waiting.map((plan) => ({
      ...plan,
      wholeMonth: wholeMonths.has(plan.chat)
    })),
    cards: cards.filter((card) => {
      if (card.state === 'sent') return true
      const removal = removals.data?.find(
        (row) =>
          row.card_id === card.id ||
          (row.provider_campaign_id &&
            row.provider_campaign_id === card.klaviyoCampaignId)
      )
      if (
        removal?.state === 'removed' &&
        (card.state !== 'scheduled' || removal.cancelled_schedule)
      ) {
        if (
          removal.error === deletedInKlaviyo &&
          removal.card_id === card.id &&
          (!card.date || card.date >= today)
        )
          gone.push({ id: card.id, title: card.title, date: card.date })
        return false
      }
      if (removal?.state === 'pending') {
        card.removalPending = true
        card.move = undefined
        card.statusLabel = 'Pulling back to delete'
      }
      if (removal?.state === 'blocked')
        card.statusLabel = removal.error?.startsWith('Klaviyo did not confirm')
          ? 'Not deleted yet. It may still send, check it in Klaviyo'
          : (removal.error ?? 'Check delivery before deleting')
      // While it moves, a delete could not stop it any more.
      if (card.state !== 'scheduled' && !card.moving)
        card.removal ??= { kind: 'local' }
      return true
    }),
    holidays,
    audiences: engagedAudiences(history),
    klaviyoSync: {
      pulledAt: mirrorSync?.pulled_at ?? null,
      state: mirrorSync?.state ?? null
    } as KlaviyoSyncView | null,
    references: allowedReferences.map((r) => ({
      id: r.id,
      subject: r.subject,
      html:
        originals.get(r.inbox_message_id ?? '')?.html ??
        originalPreviewHtml(r.safe_html)
    })),
    error: errors
      ? 'Some campaigns or previews could not be read. Refresh to try again.'
      : null
  }
  return {
    view,
    /** What Klaviyo itself sent and scheduled is in the cards. */
    klaviyoRead: history?.live === true
  }
}
export type CampaignPageData = Awaited<ReturnType<typeof campaignPageData>>
