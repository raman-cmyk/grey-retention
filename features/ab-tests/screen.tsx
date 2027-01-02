import { Check } from 'lucide-react'
import type { Route } from 'next'
import { ActionButton } from '@/components/gros/action'
import { buttonClasses, ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { cn } from '@/lib/utils'
import { findTestIdeas, makeFlowTest } from './actions'
import type { AbGoal, AbSide, AbTest } from './contract'
import type { Idea } from './ideas'
import { stepsFor, type Lever } from './places'
import styles from './tests.module.css'

/** ABT-001: every A/B test of the store, and the best thing to test next. */
export const count = (n: number) => new Intl.NumberFormat('en-US').format(n)
export const share = (goals: number | null, people: number | null) =>
  goals === null || !people
    ? null
    : `${Math.round((goals / people) * 1000) / 10}%`

const did: Record<AbGoal, string> = {
  orders: 'ordered',
  clicks: 'clicked',
  signups: 'signed up'
}

const kinds: Record<AbTest['kind'], string> = {
  flow: 'Flow',
  popup: 'Popup',
  popup_offer: 'Popup',
  campaign: 'Email'
}

function Version({
  side,
  goal,
  won
}: {
  side: AbSide
  goal: AbGoal
  won: boolean
}) {
  return (
    <p className={cn('type-body', styles.version, won && styles.won)}>
      <span className={styles.letter}>
        {won ? (
          <Check aria-label="Winner" size={16} strokeWidth={3} />
        ) : (
          side.key.toUpperCase()
        )}
      </span>
      <span className={styles.label} title={side.label}>
        {side.label}
      </span>
      <span>{side.people === null ? '' : `${count(side.people)} people`}</span>
      <span>
        {side.goals !== null && side.people
          ? `${share(side.goals, side.people)} ${did[goal]}`
          : ''}
      </span>
    </p>
  )
}

function Row({ test, progress }: { test: AbTest; progress?: number | null }) {
  return (
    <li>
      <Link href={test.href as Route} className={styles.row}>
        <span className="min-w-0">
          <span className={cn('type-body-strong block', styles.label)}>
            {test.name}
          </span>
          <span className="type-caption block break-words text-[var(--stone)]">
            {kinds[test.kind]} · {test.place}
          </span>
        </span>
        <span className={styles.versions}>
          {test.sides.map((side) => (
            <Version
              key={side.key}
              side={side}
              goal={test.goal}
              won={test.winner === side.key}
            />
          ))}
        </span>
        <span className="type-caption">
          {progress != null ? (
            <span className={cn('block', styles.track)} aria-hidden>
              <span style={{ width: `${Math.round(progress * 100)}%` }} />
            </span>
          ) : null}
          {test.words}
        </span>
      </Link>
    </li>
  )
}

const leverNames: Record<Lever, string> = {
  offer: 'Offer',
  timing: 'Timing',
  more: 'One more email',
  letter: 'Design or letter',
  opening: 'First lines'
}

/** How the test is started: by GROS, in the popup's window, or in Klaviyo. */
function Start({ idea, main }: { idea: Idea; main: boolean }) {
  const spoken = `${leverNames[idea.lever]} in ${idea.place}`
  const kind = main ? 'main' : 'outline'
  if (idea.source === 'draft')
    return (
      <ActionButton
        action={makeFlowTest}
        label="Make this test"
        spokenLabel={`Make this test: ${spoken}`}
        kind={kind}
        size="row"
        fields={{ flow: idea.id, kind: 'offer', code: idea.code ?? '' }}
      />
    )
  if (idea.source === 'popup')
    return (
      <ButtonLink
        href={
          `/popups/${idea.id}/offer-test?offer=${encodeURIComponent(idea.offer ?? '')}` as Route
        }
        label="Make this test"
        spoken={`Make this test: ${spoken}`}
        kind={kind}
        size="row"
      />
    )
  return (
    <a
      href={
        idea.source === 'flow'
          ? `https://www.klaviyo.com/flow/${encodeURIComponent(idea.id)}/edit`
          : 'https://www.klaviyo.com/campaigns'
      }
      target="_blank"
      rel="noopener noreferrer"
      className={buttonClasses(kind, 'row')}
      aria-label={`Open in Klaviyo: ${spoken}`}
    >
      Open in Klaviyo
    </a>
  )
}

export function BestToTest({
  ideas,
  canFind,
  at
}: {
  ideas: Idea[]
  /** The viewer is the owner. */
  canFind: boolean
  /** The day GROS looked, in words; null: never. */
  at: string | null
}) {
  return (
    <Card size="small">
      <div className={styles.bar}>
        <div>
          <h2 className="type-heading">Best thing to test</h2>
          {ideas.length && at ? (
            <p className="type-caption text-[var(--stone)]">
              {ideas.some((i) => i.sample) ? 'Sample numbers. ' : ''}GROS looked
              on {at}
            </p>
          ) : null}
        </div>
        {canFind ? (
          <ActionButton
            action={findTestIdeas}
            label={ideas.length ? 'Look again' : 'Find the best test'}
            kind={ideas.length ? 'quiet' : 'main'}
            size="row"
          />
        ) : null}
      </div>
      {ideas.length ? (
        <ol className={styles.ideas}>
          {ideas.map((idea, i) => {
            const steps = stepsFor(idea.source, idea.lever, idea.goal, idea.b)
            return (
              <li key={`${idea.source}:${idea.id}`} className={styles.idea}>
                <div className={styles.reason}>
                  <h3 className="type-body-strong">
                    {leverNames[idea.lever]} in {idea.place}
                  </h3>
                  <p className="type-body">{idea.why}</p>
                  <p className="type-caption text-[var(--stone)]">
                    {[
                      ...idea.facts,
                      ...(idea.weeks
                        ? [`The test needs at least ${idea.weeks} weeks`]
                        : [])
                    ].map((fact) => (
                      <span key={fact} className="block">
                        {fact}
                      </span>
                    ))}
                  </p>
                </div>
                <div className={styles.versions}>
                  {[idea.a, idea.b].map((label, s) => (
                    <p
                      key={s}
                      className={cn('type-body', styles.version, styles.short)}
                    >
                      <span className={styles.letter}>{s ? 'B' : 'A'}</span>
                      <span className="break-words">{label}</span>
                    </p>
                  ))}
                </div>
                {canFind ? <Start idea={idea} main={!i} /> : null}
                {canFind && steps.length ? (
                  <details className={styles.steps}>
                    <summary className="type-caption">
                      How to set it up in Klaviyo
                    </summary>
                    <ol className="type-body">
                      {steps.map((step) => (
                        <li key={step}>{step}</li>
                      ))}
                    </ol>
                  </details>
                ) : null}
              </li>
            )
          })}
        </ol>
      ) : null}
    </Card>
  )
}

const partNames = { flows: 'flow', popups: 'popup', emails: 'email' }

export function TestsScreen({
  tests,
  missing,
  best
}: {
  tests: (AbTest & { progress?: number | null })[]
  missing: ('flows' | 'popups' | 'emails')[]
  best: React.ReactNode
}) {
  const groups = [
    ['Running', tests.filter((t) => t.status === 'running')],
    ['Not started', tests.filter((t) => t.status === 'draft')],
    [
      'Finished',
      tests.filter((t) => t.status === 'answer' || t.status === 'ended')
    ]
  ] as const
  return (
    <>
      <div className={styles.bar}>
        <h1 className="type-title">A/B tests</h1>
        <ButtonLink href="/tests/new" label="New test" size="row" />
      </div>
      {best}
      {missing.length ? (
        <p role="status" className="type-body text-[var(--stone)]">
          Your {missing.map((m) => partNames[m]).join(' and ')} tests could not
          be read now. Reload in a minute.
        </p>
      ) : null}
      {groups.map(([name, rows]) =>
        rows.length ? (
          <section key={name} aria-label={name}>
            <h2 className="type-heading mb-[var(--space-3)]">{name}</h2>
            <ul className={styles.list}>
              {rows.map((t) => (
                <Row key={`${t.kind}:${t.id}`} test={t} progress={t.progress} />
              ))}
            </ul>
          </section>
        ) : null
      )}
      {!tests.length && !missing.length ? (
        <p className="type-body text-[var(--stone)]">No tests yet.</p>
      ) : null}
    </>
  )
}
