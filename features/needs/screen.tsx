import { Check, ChevronDown, Clock, Minus } from 'lucide-react'
import type { ComponentType, ReactNode } from 'react'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { CardRow, PageFrame, TopBar } from '@/components/gros/nav'
import { ErrorState } from '@/components/gros/states'
import { cn } from '@/lib/utils'
import { CheckNow } from './check-now'
import {
  mayFix,
  needGroups,
  needsSummary,
  type Need,
  type NeedState,
  type SurfaceStatus
} from './registry'

/**
 * What GROS needs (ONB-203, at /brand/needs): how much is ready, what is
 * left for the owner, and every need with what GROS does without it. All of
 * it comes from the one registry.
 */

const mist = 'bg-[var(--mist)]'

type MarkProps = { size: number; strokeWidth: number }

/** Each state in a word, its icon and its colours. */
const looks: Record<
  NeedState,
  {
    word: string
    icon: ComponentType<MarkProps>
    dot: string
    pill: string
    bar: string
  }
> = {
  ready: {
    word: 'Ready',
    icon: Check,
    dot: 'bg-[var(--lime-soft)] text-[var(--forest)]',
    pill: '',
    bar: 'bg-[var(--lime)]'
  },
  checking: {
    word: 'Checking',
    icon: Clock,
    dot: 'bg-[var(--mist)] text-[var(--stone)]',
    pill: 'bg-[var(--mist)] text-[var(--stone)]',
    bar: 'bg-[var(--stone)]'
  },
  stand_in: {
    word: 'Stand-in',
    icon: Minus,
    dot: 'bg-[var(--mist)] text-[var(--stone)]',
    pill: 'bg-[var(--mist)] text-[var(--stone)]',
    bar: 'bg-[var(--white)]'
  },
  needs_you: {
    word: 'Needs you',
    icon: ExclamationMark,
    dot: 'bg-[var(--signal-soft)] text-[var(--signal-ink)]',
    pill: 'bg-[var(--signal-soft)] text-[var(--signal-ink)]',
    bar: 'bg-[var(--signal)]'
  }
}
const barOrder: NeedState[] = ['ready', 'checking', 'stand_in', 'needs_you']

/** Lucide has this mark only inside a circle or a triangle. */
function ExclamationMark({ size, ...rest }: MarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      {...rest}
    >
      <path d="M12 6v8M12 18v.1" />
    </svg>
  )
}

type Role = 'owner' | 'admin' | 'staff'

export function NeedsScreen({
  needs,
  role
}: {
  /** Null when the needs could not be read at all. */
  needs: readonly Need[] | null
  /** A teammate only looks; an admin fixes what isn't the owner's alone. */
  role: Role
}) {
  return (
    <PageFrame
      surface="white"
      bar={<TopBar current="brand" title="What GROS needs" />}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-[var(--space-5)] gap-y-[var(--space-3)]">
        <div className="flex flex-col gap-[var(--space-1)]">
          <h1 className="type-title">What GROS needs</h1>
          <p className="type-body text-[var(--stone)]">Checked every day</p>
        </div>
        {role === 'staff' ? null : <CheckNow />}
      </div>
      {needs === null || needs.every((n) => n.unread) ? (
        <div className="[&_section]:bg-[var(--mist)]">
          <ErrorState
            title="GROS could not look just now"
            reason="Nothing was changed. Open this page again in a minute."
            action={<ButtonLink href="/brand/needs" label="Try again" />}
          />
        </div>
      ) : (
        <Checked needs={needs} role={role} />
      )}
    </PageFrame>
  )
}

function Checked({ needs, role }: { needs: readonly Need[]; role: Role }) {
  return (
    <>
      <CardRow>
        <Ready needs={needs} />
        <Left needs={needs} role={role} />
      </CardRow>
      <div className="flex flex-col gap-[var(--space-1)] pt-[var(--space-5)] pl-[var(--space-1)]">
        <h2 className="type-number-md">Everything GROS checks</h2>
        <p className="type-body text-[var(--stone)]">
          Open a line to see the backup
        </p>
      </div>
      <CardRow>
        {needGroups.map((group) => (
          <Card
            key={group.key}
            label={group.label}
            size="small"
            className={cn(mist, 'p-[var(--space-6)] max-sm:p-[var(--space-4)]')}
          >
            <h3 className="type-heading">{group.label}</h3>
            <div className="mt-[var(--space-4)] flex flex-col gap-[var(--space-2)]">
              {needs
                .filter((n) => n.group === group.key)
                .map((n) => (
                  <Row key={n.key} need={n} />
                ))}
            </div>
          </Card>
        ))}
      </CardRow>
    </>
  )
}

const statusWords = (s: SurfaceStatus) =>
  s.state === 'ready'
    ? 'Ready'
    : s.state === 'checking'
      ? 'Checking'
      : `${s.left} ${s.left === 1 ? 'thing' : 'things'} left`

function Ready({ needs }: { needs: readonly Need[] }) {
  const { ready, total, surfaces } = needsSummary(needs)
  const claude = needs.find((n) => n.key === 'claude')
  const claudeWords =
    claude?.state === 'needs_you'
      ? 'Off'
      : surfaces.claude.state === 'ready'
        ? 'On'
        : statusWords(surfaces.claude)
  return (
    <Card
      size="small"
      label="Ready now"
      className="flex flex-col bg-[var(--forest)] text-[var(--white)] [&>div]:flex [&>div]:flex-1 [&>div]:flex-col [&>div]:justify-between [&>div]:gap-[var(--space-6)]"
    >
      <div className="flex flex-col gap-[var(--space-5)]">
        <h2 className="type-heading">
          <span className="type-number-lg text-[var(--lime)]">{ready}</span> of{' '}
          {total} ready
        </h2>
        <div
          aria-hidden
          className="grid auto-cols-fr grid-flow-col gap-[var(--space-1)]"
        >
          {barOrder.flatMap((state) =>
            needs
              .filter((n) => n.state === state)
              .map((n) => (
                <span
                  key={n.key}
                  className={cn(
                    'gros-mark h-3.5 rounded-[var(--radius-pill)]',
                    looks[state].bar
                  )}
                />
              ))
          )}
        </div>
      </div>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-[var(--space-4)]">
        {[
          ['Emails', statusWords(surfaces.emails)],
          ['Popups', statusWords(surfaces.popups)],
          ['Claude designs', claudeWords]
        ].map(([name, words]) => (
          <div key={name} className="flex flex-col gap-[var(--space-1)]">
            <dt className="type-label text-[var(--lime-soft)]">{name}</dt>
            <dd className="type-heading">{words}</dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}

function Left({ needs, role }: { needs: readonly Need[]; role: Role }) {
  const { left } = needsSummary(needs)
  const first = left.findIndex((n) => n.state === 'needs_you')
  return (
    <Card
      size="small"
      label="Left for you"
      className={cn(mist, 'p-[var(--space-6)] max-sm:p-[var(--space-4)]')}
    >
      <h2 className="type-heading">Left for you</h2>
      {left.length ? (
        <ul className="mt-[var(--space-4)] flex flex-col gap-[var(--space-3)]">
          {left.map((n, i) => (
            <li
              key={n.key}
              className={cn(
                'flex flex-wrap items-center justify-between gap-x-[var(--space-5)] gap-y-[var(--space-3)] rounded-[var(--radius-md)] p-[var(--space-4)]',
                n.state === 'needs_you'
                  ? 'bg-[var(--signal-soft)]'
                  : 'bg-[var(--white)]'
              )}
            >
              <Words
                need={n}
                className="flex-[1_1_220px]"
                tone={
                  n.state === 'needs_you'
                    ? 'text-[var(--signal-ink)]'
                    : 'text-[var(--stone)]'
                }
              />
              {n.fix && mayFix(n, role) ? (
                <ButtonLink
                  href={n.fix.href}
                  label={n.fix.label}
                  spoken={`${n.fix.label}: ${n.label}`}
                  size="row"
                  // One main button in a card: the first thing that waits.
                  className={
                    i === first
                      ? undefined
                      : n.state === 'needs_you'
                        ? 'bg-[var(--white)] text-[var(--ink)]'
                        : 'bg-[var(--mist)] text-[var(--ink)]'
                  }
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="type-body mt-[var(--space-4)] text-[var(--stone)]">
          {needs.some((n) => n.unread)
            ? 'GROS could not check everything just now'
            : needs.some((n) => n.state === 'checking')
              ? 'Nothing for you now. GROS is still checking'
              : 'Nothing left for you'}
        </p>
      )}
      {left.some((n) => !mayFix(n, role)) ? (
        <p className="type-body mt-[var(--space-4)] text-[var(--stone)]">
          {role === 'staff'
            ? 'The workspace owner can fix this'
            : 'The workspace owner can fix the rest'}
        </p>
      ) : null}
    </Card>
  )
}

function Words({
  need,
  tone = 'text-[var(--stone)]',
  className
}: {
  need: Need
  tone?: string
  className?: string
}): ReactNode {
  return (
    <span
      className={cn('flex min-w-0 flex-col gap-[var(--space-1)]', className)}
    >
      <span className="type-body-strong">{need.label}</span>
      <span className={cn('type-label', tone)}>{need.detail}</span>
    </span>
  )
}

function Row({ need }: { need: Need }) {
  const look = looks[need.state]
  const Icon = look.icon
  const open = need.state === 'needs_you' || need.state === 'stand_in'
  return (
    <details
      open={open}
      className="group rounded-[var(--radius-md)] bg-[var(--white)]"
    >
      <summary className="flex min-h-[var(--control-lg)] cursor-pointer list-none items-center gap-[var(--space-3)] rounded-[var(--radius-md)] px-[var(--space-4)] py-[var(--space-3)] [&::-webkit-details-marker]:hidden">
        <span
          // The pill says the other states in words.
          {...(need.state === 'ready'
            ? { role: 'img', 'aria-label': look.word }
            : { 'aria-hidden': true })}
          className={cn(
            'gros-progress-circle grid shrink-0 place-items-center rounded-[var(--radius-pill)]',
            look.dot
          )}
        >
          <Icon aria-hidden size={20} strokeWidth={2.4} />
        </span>
        <Words need={need} className="flex-1" />
        {need.state === 'ready' ? null : (
          <span
            className={cn(
              'type-caption inline-flex min-h-8 shrink-0 items-center rounded-[var(--radius-pill)] px-[var(--space-3)] font-semibold',
              look.pill
            )}
          >
            {look.word}
          </span>
        )}
        <ChevronDown
          aria-hidden
          size={20}
          strokeWidth={2}
          className="shrink-0 text-[var(--stone)] group-open:rotate-180"
        />
      </summary>
      <p className="type-body pr-[var(--space-4)] pb-[var(--space-4)] pl-[60px]">
        <span className="text-[var(--stone)]">Without it:</span> {need.without}
      </p>
    </details>
  )
}
