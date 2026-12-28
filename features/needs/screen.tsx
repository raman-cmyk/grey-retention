import { Check, Clock, Minus } from 'lucide-react'
import type { Route } from 'next'
import type { ComponentType, ReactNode } from 'react'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { NavigationLink } from '@/components/gros/navigation-link'
import { ErrorState } from '@/components/gros/states'
import { editSectionHref } from '@/features/brand-profile/tabs'
import { cn } from '@/lib/utils'
import { CheckNow } from './check-now'
import {
  mayFix,
  needDefinitions,
  needKeys,
  needsSummary,
  type Need,
  type NeedKey,
  type NeedState,
  type SurfaceStatus
} from './registry'

/**
 * What GROS needs (ONB-203, a part of Brand at /brand#needs). Every need of
 * the one registry shows once: what is left for the owner on top, with its
 * one button and what GROS does until then; the rest quietly below.
 */

type MarkProps = { size: number; strokeWidth: number }

/** Each state in a word, its icon and its colours. */
const looks: Record<
  NeedState,
  { word: string; icon: ComponentType<MarkProps>; dot: string }
> = {
  ready: {
    word: 'Ready',
    icon: Check,
    dot: 'bg-[var(--lime-soft)] text-[var(--forest)]'
  },
  checking: {
    word: 'Checking',
    icon: Clock,
    dot: 'bg-[var(--mist)] text-[var(--stone)]'
  },
  stand_in: {
    word: 'Missing',
    icon: Minus,
    dot: 'bg-[var(--mist)] text-[var(--stone)]'
  },
  needs_you: {
    word: 'Needs you',
    icon: ExclamationMark,
    dot: 'bg-[var(--signal-soft)] text-[var(--signal-ink)]'
  }
}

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

/** Where each need is kept, so a ready one can still be changed. */
const places: Partial<Record<NeedKey, Route>> = {
  ...Object.fromEntries(
    needKeys.flatMap((key) => {
      const { fix } = needDefinitions[key]
      return fix ? [[key, fix.href]] : []
    })
  ),
  website: editSectionHref('identity') as Route,
  stock: '/brand/products' as Route
}

type Role = 'owner' | 'admin' | 'staff'

/**
 * What GROS needs (ONB-203), a part of the one Brand page (UI-BRAND-7:
 * never a page of its own).
 */
export function NeedsContent({
  needs,
  role
}: {
  /** Null when the needs could not be read at all. */
  needs: readonly Need[] | null
  /** A teammate only looks; an admin fixes what isn't the owner's alone. */
  role: Role
}) {
  if (needs === null || needs.every((n) => n.unread))
    return (
      <ErrorState
        title="GROS could not look just now"
        reason="Nothing was changed. Open this page again in a minute."
        action={<ButtonLink href="/brand#needs" label="Try again" />}
      />
    )
  return (
    <>
      <Ready needs={needs} role={role} />
      <Left needs={needs} role={role} />
      <Rest needs={needs} role={role} />
    </>
  )
}

/**
 * The same needs on Home (UI-BRAND-7, the owner: "what GROS needs to be in
 * home too"): the count, what waits for this person, and the way to all of
 * it on Brand. Short on purpose: Home is for today.
 */
export function NeedsHomeCard({
  needs,
  role
}: {
  needs: readonly Need[] | null
  role: Role
}) {
  if (needs === null || needs.every((n) => n.unread)) return null
  const { ready, total, left } = needsSummary(needs)
  const open = left.filter((n) => n.fix && mayFix(n, role))
  // Nothing waits for this person: Home stays about today.
  if (!open.length) return null
  const shown = open.slice(0, 6)
  const first = shown.findIndex((n) => n.state === 'needs_you')
  return (
    <Card label="What GROS needs">
      <div className="flex items-baseline justify-between gap-[var(--space-6)]">
        <h2 className="type-heading">What GROS needs</h2>
        <NavigationLink
          href={'/brand#needs' as Route}
          className="type-body-strong text-[var(--forest)] underline"
        >
          {open.length > shown.length
            ? `All ${open.length} · ${ready} of ${total} ready`
            : `${ready} of ${total} ready`}
        </NavigationLink>
      </div>
      <ul className="mt-[var(--space-6)] flex flex-col gap-[var(--space-5)]">
        {shown.map((n, i) => (
          <li
            key={n.key}
            className="flex flex-wrap items-center gap-x-[var(--space-4)] gap-y-[var(--space-3)]"
          >
            <Mark state={n.state} />
            <Words need={n} until className="flex-[1_1_220px]" />
            {n.fix ? (
              <ButtonLink
                href={n.fix.href}
                label={n.fix.label}
                spoken={`${n.fix.label}: ${n.label}`}
                size="row"
                kind={i === first ? 'main' : 'outline'}
              />
            ) : null}
          </li>
        ))}
      </ul>
    </Card>
  )
}

const statusWords = (s: SurfaceStatus) =>
  s.state === 'ready'
    ? 'Ready'
    : s.state === 'checking'
      ? 'Checking'
      : `${s.left} ${s.left === 1 ? 'thing' : 'things'} left`

function Ready({ needs, role }: { needs: readonly Need[]; role: Role }) {
  const { ready, total, surfaces } = needsSummary(needs)
  const claude = needs.find((n) => n.key === 'claude')
  const claudeWords =
    claude?.state === 'needs_you'
      ? 'Off'
      : surfaces.claude.state === 'ready'
        ? 'On'
        : statusWords(surfaces.claude)
  return (
    <Card size="small" label="Ready now">
      <div className="flex flex-wrap items-center justify-between gap-x-[var(--space-8)] gap-y-[var(--space-4)]">
        <h2 className="type-title">
          {ready} of {total} ready
        </h2>
        <dl className="flex flex-wrap gap-x-[var(--space-8)] gap-y-[var(--space-3)]">
          {[
            ['Emails', statusWords(surfaces.emails)],
            ['Popups', statusWords(surfaces.popups)],
            ['Claude designs', claudeWords]
          ].map(([name, words]) => (
            <div key={name} className="flex flex-col">
              <dt className="type-label text-[var(--stone)]">{name}</dt>
              <dd className="type-body-strong">{words}</dd>
            </div>
          ))}
        </dl>
        {role === 'staff' ? null : <CheckNow />}
      </div>
    </Card>
  )
}

function Left({ needs, role }: { needs: readonly Need[]; role: Role }) {
  const { left } = needsSummary(needs)
  const first = left.findIndex((n) => n.fix && mayFix(n, role))
  return (
    <Card label="Left for you">
      <h2 className="type-heading">Left for you</h2>
      {left.length ? (
        <ul className="mt-[var(--space-6)] flex flex-col gap-[var(--space-5)]">
          {left.map((n, i) => (
            <li
              key={n.key}
              className="flex flex-wrap items-center gap-x-[var(--space-4)] gap-y-[var(--space-3)]"
            >
              <Mark state={n.state} />
              <Words need={n} until className="flex-[1_1_220px]" />
              {n.fix && mayFix(n, role) ? (
                <ButtonLink
                  href={n.fix.href}
                  label={n.fix.label}
                  spoken={`${n.fix.label}: ${n.label}`}
                  size="row"
                  // One main button on the page: the first thing that waits.
                  kind={i === first ? 'main' : 'outline'}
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
        <p className="type-body mt-[var(--space-5)] text-[var(--stone)]">
          {role === 'staff'
            ? 'The workspace owner can fix this'
            : 'The workspace owner can fix the rest'}
        </p>
      ) : null}
    </Card>
  )
}

/** Everything that asks nothing of the owner: found, or still being read. */
function Rest({ needs, role }: { needs: readonly Need[]; role: Role }) {
  const { left } = needsSummary(needs)
  const rest = needs.filter((n) => !left.includes(n))
  if (!rest.length) return null
  return (
    <Card label="Taken care of">
      <h2 className="type-heading">Taken care of</h2>
      <ul className="mt-[var(--space-6)] grid grid-cols-3 gap-x-[var(--space-8)] gap-y-[var(--space-5)] max-lg:grid-cols-2 max-sm:grid-cols-1">
        {rest.map((n) => (
          <li key={n.key} className="flex items-center gap-[var(--space-3)]">
            <Mark state={n.state} />
            <Words
              need={n}
              until={n.state === 'stand_in'}
              href={mayFix(n, role) ? places[n.key] : undefined}
            />
          </li>
        ))}
      </ul>
    </Card>
  )
}

function Mark({ state }: { state: NeedState }) {
  const { word, icon: Icon, dot } = looks[state]
  return (
    <span
      role="img"
      aria-label={word}
      className={cn(
        'gros-progress-circle grid shrink-0 place-items-center rounded-[var(--radius-pill)]',
        dot
      )}
    >
      <Icon aria-hidden size={20} strokeWidth={2.4} />
    </span>
  )
}

function Words({
  need,
  until = false,
  href,
  className
}: {
  need: Need
  /** Also say what GROS does while it is missing. */
  until?: boolean
  /** Where he looks at it or changes it. */
  href?: Route
  className?: string
}): ReactNode {
  return (
    <span className={cn('flex min-w-0 flex-col', className)}>
      {href ? (
        <NavigationLink
          href={href}
          className="type-body-strong -mt-5 inline-flex min-h-11 items-end self-start hover:underline"
        >
          {need.label}
        </NavigationLink>
      ) : (
        <span className="type-body-strong">{need.label}</span>
      )}
      <span className="type-body text-[var(--stone)]">
        {need.detail}
        {until ? `. Until then: ${need.without}` : ''}
      </span>
    </span>
  )
}
