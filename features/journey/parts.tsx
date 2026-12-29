import type { Route } from 'next'
import {
  ArrowRight,
  Bell,
  Mail,
  MessageSquare,
  type LucideIcon
} from 'lucide-react'
import { buttonClasses } from '@/components/gros/button'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { EmptyState, ErrorState } from '@/components/gros/states'
import { cn } from '@/lib/utils'
import type { FlowDefinition } from '@/lib/providers/klaviyo/flow-definitions'
import { FreshSoon } from './fresh-soon'
import { ForgetList } from './back-to-list'
import styles from './journey.module.css'
import type { ReadProblem } from './read'
import type { Message } from './sequence'

export const journeyHref: Route = '/journey'
export const setupHref: Route = '/journey/setup'
export const liveHref: Route = '/journey/live'
export const templatesHref: Route = '/journey/templates'
export const templateHref = (key: string) => `${templatesHref}/${key}` as Route
export const designHref: Route = '/journey/design'
export const packHref = (id: string) => `${designHref}/${id}` as Route
export const flowHref = (id: string) => `/journey/${id}` as Route
export const connectHref: Route = '/settings?section=connections'

export const channelNames: Record<Message['channel'], string> = {
  email: 'Email',
  text: 'Text',
  push: 'App message',
  whatsapp: 'WhatsApp'
}
export function ChannelIcon({ channel }: { channel: Message['channel'] }) {
  const Icon =
    channel === 'email' ? Mail : channel === 'push' ? Bell : MessageSquare
  return <Icon aria-hidden size={18} strokeWidth={2} className="shrink-0" />
}

/** What a flow sends, counted in words: 2 emails, 1 text. */
export function messageWords(channels: Message['channel'][]) {
  const count = (n: number, word: string) =>
    n ? [`${n} ${word}${n === 1 ? '' : 's'}`] : []
  const emails = channels.filter((c) => c === 'email').length
  const texts = channels.filter((c) => c === 'text').length
  return (
    [
      ...count(emails, 'email'),
      ...count(texts, 'text'),
      ...count(channels.length - emails - texts, 'other message')
    ].join(', ') || 'No messages'
  )
}

const statusWord = (status: FlowDefinition['status']) =>
  status === 'live' ? 'Live' : status === 'manual' ? 'Manual' : 'Off'

/** Whether a flow is on, always as a word. */
export function FlowStatus({ status }: { status: FlowDefinition['status'] }) {
  const live = status === 'live'
  return (
    <span
      className={cn(
        'gros-status inline-flex shrink-0 items-center gap-[var(--space-2)] rounded-[var(--radius-pill)]',
        live
          ? 'bg-[var(--forest)] text-[var(--white)]'
          : 'bg-[var(--white)] text-[var(--ink)]'
      )}
    >
      {live ? (
        <span
          aria-hidden
          className="gros-status-dot rounded-[var(--radius-pill)] bg-[var(--lime)]"
        />
      ) : null}
      {statusWord(status)}
    </span>
  )
}

export function Tabs({
  current
}: {
  current: 'journey' | 'live' | 'templates' | 'design' | 'setup'
}) {
  return (
    <nav aria-label="Flows" className="flex flex-wrap gap-[var(--space-2)]">
      {current === 'live' ? null : <ForgetList />}
      {(
        [
          ['journey', 'Journey', journeyHref],
          ['live', 'Live flows', liveHref],
          ['templates', 'Templates', templatesHref],
          ['design', 'Design pack', designHref],
          ['setup', 'Setup', setupHref]
        ] as const
      ).map(([key, name, href]) => (
        <Link
          key={key}
          href={href}
          aria-current={key === current ? 'page' : undefined}
          className={cn(
            'gros-tab inline-flex items-center rounded-[var(--radius-pill)]',
            key === current
              ? 'bg-[var(--forest)] text-[var(--white)]'
              : 'bg-[var(--white)] text-[var(--ink)]'
          )}
        >
          {name}
        </Link>
      ))}
    </nav>
  )
}

export function SampleNote({ sample }: { sample: boolean }) {
  return sample ? (
    <p className="type-caption text-[var(--stone)]">
      Sample data, not your store
    </p>
  ) : null
}

/** Minutes, hours or days, in the owner's words. */
export function agoWords(at: number, now = Date.now()) {
  const minutes = Math.max(1, Math.round((now - at) / 60_000))
  const [n, word] =
    minutes < 60
      ? [minutes, 'minute']
      : minutes < 48 * 60
        ? [Math.round(minutes / 60), 'hour']
        : [Math.round(minutes / 1440), 'day']
  return `${n} ${word}${n === 1 ? '' : 's'} ago`
}

/** FLOW-SPEED-001: the page shows an older read; the new one is coming. */
export function Updating({
  view
}: {
  view: { state: string; updating?: boolean; at?: number | null }
}) {
  return view.updating && view.at ? (
    <FreshSoon key={view.at} ago={agoWords(view.at)} />
  ) : null
}

/** Why the store's flows cannot be shown, and the one thing to do. */
export function Problem({
  problem,
  here
}: {
  problem: ReadProblem
  here: Route
}) {
  const link = (label: string, href: Route) => (
    <Link href={href} className={buttonClasses('main')}>
      {label}
    </Link>
  )
  if (problem.state === 'not_connected')
    return (
      <EmptyState
        title="Connect Klaviyo first"
        action={link('Connect Klaviyo', connectHref)}
      />
    )
  if (problem.state === 'reconnect')
    return (
      <ErrorState
        title="Klaviyo needs reconnecting"
        reason="Your Klaviyo key no longer works. Your flows in Klaviyo are not affected."
        action={link('Reconnect Klaviyo', connectHref)}
      />
    )
  return (
    <ErrorState
      title="Your flows could not be read"
      reason={problem.reason}
      action={
        problem.retry
          ? link('Try again', here)
          : link('Open Settings', connectHref)
      }
    />
  )
}

/** A flow's icon: lime while the flow is on. */
export function FlowIcon({
  icon: Icon,
  on
}: {
  icon: LucideIcon
  on: boolean
}) {
  return (
    <span aria-hidden className={styles.icon} data-on={on}>
      <Icon size={22} strokeWidth={2} />
    </span>
  )
}

/** A flow's status in a list, in its own column. */
export function RowStatus({ status }: { status: FlowDefinition['status'] }) {
  const live = status === 'live'
  return (
    <span className={cn(styles.status, 'type-label')} data-live={live}>
      {statusWord(status)}
    </span>
  )
}

/** Opens a flow from its row: an arrow, with the flow's name for screen readers. */
export function FlowArrow({ href, name }: { href: Route; name: string }) {
  return (
    <Link href={href} aria-label={`See flow ${name}`} className={styles.arrow}>
      <ArrowRight aria-hidden size={20} strokeWidth={2} />
    </Link>
  )
}

/** One flow: what it is, whether it is on, what it sends, and the button. */
export function Row({
  icon,
  title,
  line,
  note,
  status,
  sends,
  children
}: {
  icon: LucideIcon
  title: string
  line?: string
  /** What the owner should know about it, in dark text. */
  note?: string | null
  status?: FlowDefinition['status']
  sends?: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <li className={styles.row}>
      <FlowIcon icon={icon} on={status === 'live'} />
      <div>
        <p className="type-body-strong break-words">{title}</p>
        {line ? (
          <p className="type-caption mt-0.5 break-words text-[var(--stone)]">
            {line}
          </p>
        ) : null}
        {note ? (
          <p className="type-caption mt-0.5 break-words text-[var(--ink)]">
            {note}
          </p>
        ) : null}
      </div>
      <div>{status ? <RowStatus status={status} /> : null}</div>
      <div className="type-caption text-[var(--stone)]">{sends}</div>
      <div className={styles.rowEnd}>{children}</div>
    </li>
  )
}
