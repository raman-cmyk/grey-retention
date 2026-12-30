import { Check } from 'lucide-react'
import type { Route } from 'next'
import { ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { cn } from '@/lib/utils'
import { findTestIdeas, makeFlowTest } from './actions'
import type { AbGoal, AbSide, AbTest } from './contract'
import type { Idea } from './ideas'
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

export function BestToTest({
  ideas,
  canFind,
  found
}: {
  ideas: Idea[]
  /** A flow is ready for a test, and the viewer is the owner. */
  canFind: boolean
  /** GROS looked before. */
  found: boolean
}) {
  return (
    <Card size="small">
      <div className={styles.bar}>
        <h2 className="type-heading">Best thing to test</h2>
        {canFind ? (
          <ActionButton
            action={findTestIdeas}
            label={found && ideas.length ? 'Look again' : 'Find the best test'}
            kind={ideas.length ? 'quiet' : 'main'}
            size="row"
          />
        ) : null}
      </div>
      {ideas.length ? (
        <ul className={styles.ideas}>
          {ideas.map(({ flow, flowName, why, change, sides }, i) => (
            <li key={flow} className={styles.idea}>
              <div>
                <p className="type-body-strong">
                  {change.kind === 'offer' ? 'Offer' : 'Subject'} in {flowName}
                </p>
                <p className="type-caption text-[var(--stone)]">{why}</p>
              </div>
              <div className={styles.versions}>
                {sides.map((label, s) => (
                  <p
                    key={s}
                    className={cn('type-body', styles.version, styles.short)}
                  >
                    <span className={styles.letter}>{s ? 'B' : 'A'}</span>
                    <span className={styles.label} title={label}>
                      {label}
                    </span>
                  </p>
                ))}
              </div>
              {canFind ? (
                <ActionButton
                  action={makeFlowTest}
                  label="Make this test"
                  spokenLabel={`Make this test: ${flowName}`}
                  kind={i ? 'outline' : 'main'}
                  size="row"
                  fields={
                    change.kind === 'offer'
                      ? { flow, kind: 'offer', code: change.to.code }
                      : {
                          flow,
                          kind: 'subject',
                          subject: change.subject,
                          preview: change.preview
                        }
                  }
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : canFind ? null : (
        <p className="type-body text-[var(--stone)]">
          Needs a flow with every email ready, before it is saved in Klaviyo.{' '}
          <Link href="/journey" className="underline">
            Open Flows
          </Link>
        </p>
      )}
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
