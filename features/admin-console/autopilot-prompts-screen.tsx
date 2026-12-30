import type { Route } from 'next'
import { ButtonLink } from '@/components/gros/button'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import {
  industriesOf,
  leftOut,
  maxStrategies,
  strategiesOf,
  type LibraryPrompt
} from '@/features/autopilot-prompts/library'

const href = (path: string) => `/admin/autopilot${path}` as Route

/**
 * AUTO-PROMPT-001 (owner request, 30 Dec 2026): the Autopilot prompter. What
 * Autopilot is told for each industry, and the campaign strategies it may
 * choose from, each opening its editor.
 */
export function AutopilotPromptsScreen({
  library,
  isSuper,
  planner
}: {
  library: LibraryPrompt[]
  isSuper: boolean
  /** The planner's own instructions in the Prompt library, once it is there. */
  planner: Route | null
}) {
  const industries = industriesOf(library)
  const tooMany = leftOut(library)
  const names = new Map(industries.map((p) => [p.key, p.card.name]))
  return (
    <>
      <p className="type-body max-w-[720px] text-[var(--stone)]">
        Autopilot reads the prompt of the store’s industry and picks a strategy
        for every campaign. A prompt never lifts a store’s limits: its maximum
        discount, real codes, closed days and own rules always win.
        {planner ? (
          <>
            {' '}
            What it is told for every store is in the{' '}
            <Link href={planner} className="underline">
              Prompt library
            </Link>
            .
          </>
        ) : null}
      </p>
      <Group
        title="Industries"
        add={isSuper ? ['New industry', href('/new?kind=industry')] : null}
      >
        {industries.map((p) => (
          <Row
            key={p.key}
            prompt={p}
            isSuper={isSuper}
            about={p.card.text}
            note={p.own ? `Stores that sell ${p.card.words.join(', ')}` : null}
          />
        ))}
      </Group>
      <Group
        title="Campaign strategies"
        about={`Autopilot chooses from ${maxStrategies} at most for a store: first those for its industry, then yours, then GROS’s.`}
        add={isSuper ? ['New strategy', href('/new?kind=strategy')] : null}
      >
        {strategiesOf(library).map((p) => (
          <Row
            key={p.key}
            prompt={p}
            isSuper={isSuper}
            about={p.card.when}
            note={
              [
                tooMany.has(p.key)
                  ? `Left out for some stores: more than ${maxStrategies} fit them`
                  : null,
                p.card.industries
                  ? `Only ${p.card.industries.map((k) => names.get(k) ?? 'a deleted industry').join(', ')}`
                  : null
              ]
                .filter(Boolean)
                .join(' · ') || null
            }
          />
        ))}
      </Group>
    </>
  )
}

function Group({
  title,
  about,
  add,
  children
}: {
  title: string
  about?: string
  add: [string, Route] | null
  children: React.ReactNode
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-[var(--space-4)]">
      <div className="flex min-h-[44px] flex-wrap items-center justify-between gap-[var(--space-4)]">
        <h2 className="type-heading">{title}</h2>
        {add ? (
          <ButtonLink href={add[1]} label={add[0]} kind="outline" />
        ) : null}
      </div>
      {about ? <p className="type-body text-[var(--stone)]">{about}</p> : null}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-[var(--space-4)]">
        {children}
      </ul>
    </section>
  )
}

function Row({
  prompt: { key, card, own, changed },
  isSuper,
  about,
  note
}: {
  prompt: LibraryPrompt
  isSuper: boolean
  about: string
  note: string | null
}) {
  const state = [
    card.off ? 'Off' : null,
    own ? 'Yours' : changed ? 'Changed' : null,
    note
  ].filter(Boolean)
  return (
    <li>
      <Link
        href={href(`/${key}`)}
        aria-label={`${isSuper ? 'Edit' : 'Open'} ${card.name}`}
        className="flex h-full flex-col gap-[var(--space-2)] rounded-[var(--radius-md)] bg-[var(--white)] p-[var(--space-5)]"
      >
        <span className="type-body-strong">{card.name}</span>
        <span className="type-body line-clamp-2 text-[var(--stone)]">
          {about}
        </span>
        {state.length ? (
          <span className="type-caption mt-auto line-clamp-2 text-[var(--forest)]">
            {state.join(' · ')}
          </span>
        ) : null}
      </Link>
    </li>
  )
}
