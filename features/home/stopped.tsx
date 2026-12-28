import type { Route } from 'next'
import { Check, Clock } from 'lucide-react'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import type { StoppedView } from './stopped-model'

/** Something that worked has stopped: what, one way on, and what goes on. */
export function Stopped({
  view,
  canFix
}: {
  view: StoppedView
  canFix: boolean
}) {
  return (
    <>
      <Card
        size="small"
        label={view.title}
        className="bg-[var(--signal-soft)] [&>div]:flex [&>div]:flex-wrap [&>div]:items-center [&>div]:justify-between [&>div]:gap-[var(--space-5)]"
      >
        <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-[var(--space-1)]">
          <h2 className="type-number-md">{view.title}</h2>
          <p className="type-body text-[var(--signal-ink)]">
            {view.line}
            {canFix ? '' : '. The workspace owner can fix it'}
          </p>
          {view.more ? (
            <Link
              href={'/brand#needs' as Route}
              className="type-label inline-flex min-h-[var(--control-sm)] items-center self-start text-[var(--ink)] underline"
            >
              {view.more === 1
                ? '1 more thing stopped'
                : `${view.more} more things stopped`}
            </Link>
          ) : null}
        </div>
        {view.fix && canFix ? (
          <ButtonLink href={view.fix.href} label={view.fix.label} />
        ) : null}
      </Card>
      {view.working.length || view.waiting.length ? (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,340px),1fr))] gap-[var(--space-5)]">
          <Lines title="Still working" icon={Check} lines={view.working} />
          <Lines title="Waiting" icon={Clock} lines={view.waiting} />
        </div>
      ) : null}
    </>
  )
}

function Lines({
  title,
  icon: Icon,
  lines
}: {
  title: string
  icon: typeof Check
  lines: readonly string[]
}) {
  if (!lines.length) return null
  return (
    <Card size="small" label={title}>
      <h3 className="type-heading">{title}</h3>
      <ul className="mt-[var(--space-4)] flex flex-col gap-[var(--space-3)]">
        {lines.map((line) => (
          <li
            key={line}
            className="type-body flex items-center gap-[var(--space-3)]"
          >
            <Icon
              aria-hidden
              size={20}
              strokeWidth={2}
              className={
                title === 'Waiting'
                  ? 'shrink-0 text-[var(--stone)]'
                  : 'shrink-0 text-[var(--forest)]'
              }
            />
            {line}
          </li>
        ))}
      </ul>
    </Card>
  )
}
