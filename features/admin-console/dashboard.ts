import type { RetirementLine } from '@/features/ai/retirement-watch'
import type { LiveSwitch } from '@/features/operations/live-switches'
import type { AiUsage, KlaviyoHealth, Plans, StoreRow } from './data'

/**
 * ADM-DASH-001: what the admin Dashboard says, from the reads the other
 * admin pages already make. A read that failed is `null` and is said to
 * have failed: it never counts as "nothing is wrong".
 */
export type DashboardData = {
  stores: StoreRow[] | null
  klaviyo: KlaviyoHealth | null
  plans: Plans | null
  usage: AiUsage | null
  /** Support questions still open. */
  openTickets: number | null
  /** Messages from the website nobody answered yet. */
  websiteMessages: number | null
  switches: LiveSwitch[]
  retirement: RetirementLine[]
}

export type Attention = {
  key: string
  title: string
  detail: string
  href: string
}

type Billing = Plans['stores'][number]

/** A trial that ended, or a payment that did not come in. */
export function billingProblem(b: Billing, now: Date) {
  if (b.billing === 'past_due') return 'Payment is past due'
  if (
    b.billing === 'trial' &&
    b.trialEndsAt &&
    Date.parse(b.trialEndsAt) <= now.getTime()
  )
    return 'Trial ended'
  return null
}

const outOfCredits = (b: Billing) =>
  b.aiAllocationMicro !== null &&
  b.aiAllocationMicro > 0 &&
  (b.aiUsedMicro ?? 0) >= b.aiAllocationMicro &&
  b.boughtMicro <= 0

function klaviyoProblems(k: KlaviyoHealth[number]) {
  const refused = k.drafts.refused
  return [
    k.key?.status === 'revoked' ? 'Klaviyo key removed' : null,
    k.key?.status === 'active' && k.key.missingScopes.length
      ? 'Klaviyo key misses some access'
      : null,
    k.lastFailure ? 'Klaviyo work failed' : null,
    refused
      ? `${refused} ${refused === 1 ? 'draft' : 'drafts'} refused by Klaviyo`
      : null
  ]
}

/** Everything that needs an admin: the platform first, then each store. */
export function needsAttention(data: DashboardData, now: Date): Attention[] {
  const out: Attention[] = []
  const unread = [
    data.stores ? null : 'stores',
    data.klaviyo ? null : 'Klaviyo health',
    data.plans ? null : 'plans and billing',
    data.usage ? null : 'AI cost',
    data.openTickets === null ? 'support' : null,
    data.websiteMessages === null ? 'website messages' : null
  ].filter((x) => x !== null)
  if (unread.length)
    out.push({
      key: 'unread',
      title: 'Some numbers did not open',
      detail: `Could not read ${unread.join(', ')}. Try again.`,
      href: '/admin/dashboard'
    })
  if (data.openTickets)
    out.push({
      key: 'support',
      title: 'Support',
      detail: `${data.openTickets} open ${data.openTickets === 1 ? 'question' : 'questions'}`,
      href: '/admin/operations'
    })
  if (data.websiteMessages)
    out.push({
      key: 'website',
      title: 'Messages from the website',
      detail: `${data.websiteMessages} to answer`,
      href: '/admin/new-clients'
    })
  const cap = data.usage?.cap
  if (cap && cap.spentTodayMicro + cap.reservedTodayMicro >= cap.capMicro)
    out.push({
      key: 'cap',
      title: 'GROS’s own AI',
      detail: 'Today’s cap is reached',
      href: '/admin/ai'
    })
  for (const s of data.switches)
    if (s.state === 'attention')
      out.push({
        key: `switch-${s.label}`,
        title: s.label,
        detail: s.detail,
        href: '/admin/operations'
      })
  // A date nobody checked yet is housekeeping: it stays on Operations.
  for (const line of data.retirement)
    if (line.state !== 'ok' && line.state !== 'unknown')
      out.push({
        key: `model-${line.name}`,
        title: line.name,
        detail: line.detail,
        href: '/admin/operations'
      })
  for (const store of data.stores ?? []) {
    if (store.status !== 'active') continue
    const klaviyo = data.klaviyo?.find((k) => k.storeId === store.id)
    const billing = data.plans?.stores.find((b) => b.storeId === store.id)
    const problems = [
      !store.owner && !store.ownerInvite ? 'No owner' : null,
      ...(klaviyo ? klaviyoProblems(klaviyo) : []),
      billing ? billingProblem(billing, now) : null,
      billing && outOfCredits(billing) ? 'Out of credits' : null
    ].filter((x) => x !== null)
    if (problems.length)
      out.push({
        key: store.id,
        title: store.name,
        detail: problems.join(' · '),
        href: `/admin/clients/${store.id}`
      })
  }
  return out
}

/** Whole dollars and cents: an overview needs no fractions of a cent. */
export const usd = (micro: number) =>
  new Intl.NumberFormat('en', { style: 'currency', currency: 'USD' }).format(
    micro / 1_000_000
  )

export type Figure = {
  label: string
  value: string
  note: string | null
  href: string
}

/** The four numbers at the top. A failed read is "Unknown", never 0. */
export function figures(data: DashboardData): Figure[] {
  const active = data.stores?.filter((s) => s.status === 'active')
  const paused = (data.stores?.length ?? 0) - (active?.length ?? 0)
  const settingUp = active?.filter((s) => s.onboarding !== 'complete').length
  const connected = active?.filter((s) => s.klaviyo === 'active').length
  const billed = data.plans?.stores.filter((s) => s.storeStatus === 'active')
  const count = (status: Billing['billing']) =>
    billed?.filter((s) => s.billing === status).length ?? 0
  const spend = data.usage?.accounting
  return [
    {
      label: 'Active stores',
      value: active ? String(active.length) : 'Unknown',
      note:
        [
          settingUp ? `${settingUp} setting up` : null,
          paused ? `${paused} paused` : null
        ]
          .filter(Boolean)
          .join(' · ') || null,
      href: '/admin/clients'
    },
    {
      label: 'Klaviyo connected',
      value: active ? `${connected} of ${active.length}` : 'Unknown',
      note: null,
      href: '/admin/klaviyo'
    },
    {
      label: 'Paying stores',
      value: billed ? String(count('paying')) : 'Unknown',
      note: count('trial') ? `${count('trial')} on trial` : null,
      href: '/admin/plans'
    },
    {
      label: 'AI cost, 30 days',
      value:
        !spend || (spend.knownCalls === 0 && spend.calls > 0)
          ? 'Unknown'
          : usd(spend.usageMicro),
      note: spend?.estimatedMicro
        ? `${usd(spend.estimatedMicro)} more not confirmed`
        : null,
      href: '/admin/ai'
    }
  ]
}

/** The stores used last, first. */
export const recentStores = (stores: StoreRow[], limit: number) =>
  [...stores]
    .sort(
      (a, b) =>
        Date.parse(b.lastActivity ?? b.createdAt) -
        Date.parse(a.lastActivity ?? a.createdAt)
    )
    .slice(0, limit)
