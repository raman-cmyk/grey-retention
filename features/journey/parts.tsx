import type { Route } from 'next'
import { Bell, Mail, MessageSquare } from 'lucide-react'
import { buttonClasses } from '@/components/gros/button'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { EmptyState, ErrorState } from '@/components/gros/states'
import { cn } from '@/lib/utils'
import type { FlowDefinition } from '@/lib/providers/klaviyo/flow-definitions'
import type { ReadProblem } from './read'
import type { Message } from './sequence'

export const journeyHref: Route = '/journey'
export const setupHref: Route = '/journey/setup'
const connectHref: Route = '/settings?section=connections'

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
      {live ? 'Live' : status === 'manual' ? 'Manual' : 'Off'}
    </span>
  )
}

export function Tabs({ current }: { current: 'journey' | 'setup' }) {
  return (
    <nav aria-label="Flows" className="flex flex-wrap gap-[var(--space-2)]">
      {(
        [
          ['journey', 'Journey', journeyHref],
          ['setup', 'Setup', setupHref]
        ] as const
      ).map(([key, name, href]) => (
        <Link
          key={key}
          href={href}
          aria-current={key === current ? 'page' : undefined}
          className={cn(
            'inline-flex min-h-11 items-center rounded-[var(--radius-pill)] px-5 text-[15px] font-semibold',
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
