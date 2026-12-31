import { ArrowLeft, Check } from 'lucide-react'
import type { Route } from 'next'
import { ActionButton } from '@/components/gros/action'
import { ButtonLink, buttonClasses } from '@/components/gros/button'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { builtPreview, messageName } from '@/features/journey/built'
import { EmailFrame } from '@/features/journey/email-frame'
import { money } from '@/features/results/results-screen'
import { cn } from '@/lib/utils'
import { keepFlowTestSide, removeFlowTest } from './actions'
import type { BuiltEmail, BuiltFlow } from '@/features/journey/built'
import type { FlowTest } from './flow-tests'
import { testHref } from './flow-tests'
import { goalWords } from './fair'
import { count, share } from './screen'
import styles from './tests.module.css'

/** ABT-001: one test in a flow: both versions, their numbers, and the choice. */
export function FlowTestScreen({
  test,
  flow,
  other,
  asked,
  store,
  owner,
  canChange
}: {
  test: FlowTest
  /** The flow with its designs; null once it is deleted. */
  flow: BuiltFlow | null
  /** Version B's messages, or why they cannot be made now. */
  other: { messages: BuiltEmail[] } | { problem: string } | null
  asked: unknown
  store: { name: string | null; site: string | null }
  owner: boolean
  /** Changes in Klaviyo are offered (the owner's switch). */
  canChange: boolean
}) {
  const messages = flow?.emails ?? []
  const b = other && 'messages' in other ? other.messages : null
  const changed = messages.filter((m, i) => {
    const n = b?.[i]
    return (
      n && (n.html !== m.html || n.subject !== m.subject || n.text !== m.text)
    )
  })
  const open =
    changed.find((m) => String(m.position) === asked) ??
    changed[0] ??
    messages[0]
  const at = open ? messages.indexOf(open) : -1
  const kept = test.row.kept
  const choosing = owner && canChange && test.canKeep && test.status !== 'draft'
  const inKlaviyo = !!flow?.save?.held || flow?.save?.state === 'saved'
  return (
    <>
      <section aria-label="Test" className={styles.bar}>
        <div className="flex min-w-0 items-center gap-[var(--space-4)]">
          <Link
            href="/tests"
            aria-label="Back to A/B tests"
            className="inline-flex size-[var(--control-sm)] shrink-0 items-center justify-center rounded-[var(--radius-pill)] bg-[var(--white)]"
          >
            <ArrowLeft aria-hidden size={20} strokeWidth={2} />
          </Link>
          <div className="min-w-0">
            <h1 className="type-title break-words">
              {test.name} in {test.place}
            </h1>
            <p className="type-body text-[var(--stone)]">{test.words}</p>
            {other && 'problem' in other ? (
              <p className="type-body text-[var(--signal-ink)]">
                {other.problem}
              </p>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-start gap-[var(--space-2)]">
          {owner && test.status === 'draft' && !inKlaviyo ? (
            <ActionButton
              action={removeFlowTest}
              label="Remove test"
              kind="quiet"
              size="row"
              fields={{ test: test.id }}
              confirm="Remove this test? The flow keeps version A."
            />
          ) : null}
          {flow ? (
            <ButtonLink
              href={`/journey/built/${flow.id}` as Route}
              label="Open flow"
              kind={test.status === 'draft' ? 'main' : 'outline'}
              size="row"
            />
          ) : null}
        </div>
      </section>
      {changed.length > 1 ? (
        <nav aria-label="Messages" className={styles.tabs}>
          {changed.map((m) => (
            <Link
              key={m.position}
              href={`${testHref(test.id)}?email=${m.position}` as Route}
              aria-current={m === open ? 'page' : undefined}
              className={buttonClasses(m === open ? 'main' : 'outline', 'row')}
            >
              {messageName(m, messages)}
            </Link>
          ))}
        </nav>
      ) : null}
      <div className={styles.sides}>
        {test.sides.map((side) => {
          const letter = side.key.toUpperCase()
          const shown = side.key === 'a' ? open : b?.[at]
          const rate = share(side.goals, side.people)
          return (
            <section
              key={side.key}
              aria-label={`Version ${letter}`}
              className={styles.side}
            >
              <div className={styles.head}>
                <div className="min-w-0">
                  <h2 className="type-heading flex items-center gap-[var(--space-2)]">
                    Version {letter}
                    {test.winner === side.key ? (
                      <span className="type-label inline-flex items-center gap-[var(--space-1)] text-[var(--forest)]">
                        <Check aria-hidden size={18} strokeWidth={3} />
                        Winner
                      </span>
                    ) : null}
                  </h2>
                  <p className="type-body break-words">{side.label}</p>
                </div>
                {choosing && kept !== side.key ? (
                  <ActionButton
                    action={keepFlowTestSide}
                    label={`Use version ${letter}`}
                    kind={
                      test.winner === side.key && !kept ? 'main' : 'outline'
                    }
                    size="row"
                    fields={{ test: test.id, side: side.key }}
                    confirm={
                      test.status === 'running'
                        ? `End the test now and send version ${letter} to everyone new? There is no fair answer yet.`
                        : `Send version ${letter} to everyone new in this flow?`
                    }
                  />
                ) : null}
              </div>
              {side.people !== null && test.status !== 'draft' ? (
                <dl className={styles.numbers}>
                  {[
                    ['People', count(side.people)],
                    [
                      goalWords[test.goal].replace(/^./, (c) =>
                        c.toUpperCase()
                      ),
                      rate ? `${count(side.goals ?? 0)} (${rate})` : '0'
                    ],
                    ...(side.sales != null && side.people
                      ? [
                          [
                            'Sales per person',
                            money(side.sales / side.people, test.currency)
                          ]
                        ]
                      : [])
                  ].map(([name, value]) => (
                    <div key={name} className="flex flex-col-reverse">
                      <dt className="type-caption text-[var(--stone)]">
                        {name}
                      </dt>
                      <dd className="type-heading">{value}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              {shown ? (
                shown.channel === 'text' ? (
                  <p className={cn('type-body', styles.text)}>{shown.text}</p>
                ) : (
                  <>
                    <p className={cn('type-body', styles.subject)}>
                      <strong>{shown.subject}</strong>
                      <span className="block text-[var(--stone)]">
                        {shown.preview}
                      </span>
                    </p>
                    {shown.html ? (
                      <div className={styles.email}>
                        <EmailFrame
                          title={`Version ${letter} email`}
                          html={builtPreview(shown.html, 'sample', store)}
                        />
                      </div>
                    ) : null}
                  </>
                )
              ) : null}
            </section>
          )
        })}
      </div>
    </>
  )
}
