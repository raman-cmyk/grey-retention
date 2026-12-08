import { ActionButton } from '@/components/gros/action'
import { grosRoot } from '@/components/gros/font'
import { endSupport } from '@/features/admin-console/actions'
import { endStoreSupport } from './actions'
import type { SupportStatus } from './status'

/**
 * "14:30" in the store's own time zone, or "9 Dec, 14:30" when that is
 * not today there.
 */
export function until(iso: string, timezone: string, now = new Date()) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const zone = (() => {
    try {
      new Intl.DateTimeFormat('en-GB', { timeZone: timezone })
      return timezone
    } catch {
      return 'UTC'
    }
  })()
  const dayOf = (x: Date) =>
    x.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      timeZone: zone
    })
  const time = d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: zone
  })
  return dayOf(d) === dayOf(now) ? time : `${dayOf(d)}, ${time}`
}

/**
 * ADM-SUPPORT: a bar over every GROS screen while support is in the
 * store. The visiting admin sees that they are inside as support, only
 * reading, and can leave; the owner and managers see who is there, why
 * and until when, and can end it. Nothing shows when no visit is open.
 */
export function SupportBanner({
  status,
  store,
  storeName,
  timezone,
  canEnd
}: {
  status: SupportStatus | null
  store: string
  storeName: string
  timezone: string
  canEnd: boolean
}) {
  if (!status) return null
  if (status.mine)
    return (
      <Bar>
        <p className="type-body-strong">
          You are inside {storeName} as GROS support until{' '}
          {until(status.mine.endsAt, timezone)}. You can look, not change.
        </p>
        <ActionButton
          action={endSupport}
          label="End my visit"
          kind="outline"
          size="row"
          fields={{ store }}
        />
      </Bar>
    )
  const last = status.open[0]
  if (!last) return null
  const who = last.name ? `GROS support (${last.name})` : 'GROS support'
  const others = status.open.length - 1
  return (
    <Bar>
      <p className="type-body-strong">
        {who}
        {others > 0 ? ` and ${others} more` : ''} can look at this store until{' '}
        {until(last.endsAt, timezone)}: {last.reason}
      </p>
      {canEnd ? (
        <ActionButton
          action={endStoreSupport}
          label="End support now"
          kind="outline"
          size="row"
        />
      ) : null}
    </Bar>
  )
}

function Bar({ children }: { children: React.ReactNode }) {
  return (
    <section
      aria-label="GROS support visit"
      className={grosRoot(
        'border-b border-[var(--forest)] bg-[var(--white)] text-[var(--forest)]'
      )}
    >
      <div className="mx-auto flex w-full max-w-[calc(var(--page-max)+var(--space-6)*2)] flex-wrap items-center justify-between gap-[var(--space-4)] px-[var(--space-6)] py-[var(--space-2)]">
        {children}
      </div>
    </section>
  )
}
