import type { Route } from 'next'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import type { PopupEditorView } from './page-model'
import styles from './results.module.css'

const number = (n: number) => n.toLocaleString('en-US')

/**
 * POP-UX-201: a live popup's results: what needs him first, then who saw it,
 * new emails, how many sign up, and what they answered.
 */
export function PopupResults({
  view
}: {
  view: Pick<
    PopupEditorView,
    'popup' | 'stats' | 'answers' | 'alerts' | 'lift' | 'testing' | 'tested'
  >
}) {
  const views = view.stats?.views ?? 0
  const emails = view.stats?.submissions ?? 0
  const rate = views ? `${Math.round((emails / views) * 1000) / 10}%` : '–'
  const answers = view.answers.filter((q) => q.answers.some((a) => a.count > 0))
  const tested = !!view.lift || !!view.testing || view.tested > 0
  return (
    <div className={styles.results}>
      {view.alerts.map((a) => (
        <section
          key={a.kind}
          className={styles.alert}
          aria-label="Needs your attention"
        >
          <h3>{alertTitle(a.kind)}</h3>
          <p>{a.message}</p>
          {a.kind === 'signups_waiting' ? (
            <Link href={'/connections' as Route}>Connect Klaviyo</Link>
          ) : a.kind === 'not_showing' ? (
            <Link href={`/popups/${view.popup.id}/ready?line=1` as Route}>
              Show me the line
            </Link>
          ) : null}
        </section>
      ))}
      <dl className={styles.numbers}>
        <div>
          <dt>Saw it</dt>
          <dd>{number(views)}</dd>
        </div>
        <div>
          <dt>New emails</dt>
          <dd>{number(emails)}</dd>
        </div>
        <div>
          <dt>Sign up</dt>
          <dd>{rate}</dd>
        </div>
      </dl>
      {tested ? (
        <div className={styles.tests}>
          {view.lift ? <p>{view.lift}</p> : null}
          {view.testing ? <p>{view.testing}</p> : null}
          <Link href={`/popups/${view.popup.id}/tests` as Route}>
            See what GROS tested
          </Link>
        </div>
      ) : null}
      {answers.length ? (
        <section className={styles.told}>
          <h3>What they told you</h3>
          {answers.map((q) => (
            <Answers key={q.question} {...q} />
          ))}
        </section>
      ) : null}
    </div>
  )
}

function Answers({ question, answers }: PopupEditorView['answers'][number]) {
  const total = answers.reduce((n, a) => n + a.count, 0)
  return (
    <div>
      <p>{question}</p>
      <ul>
        {answers.map((a) => {
          const share = Math.round((a.count / total) * 100)
          return (
            <li key={a.answer}>
              <span>{a.answer}</span>
              <small>{number(a.count)}</small>
              <b>{share}%</b>
              <i aria-hidden="true">
                <i style={{ width: `${share}%` }} />
              </i>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** The alert's few-word title, by its kind. */
export function alertTitle(kind: string) {
  switch (kind) {
    case 'not_showing':
      return 'Your popup stopped showing'
    case 'no_signups':
      return 'People see it, nobody signs up'
    case 'offer_ended':
      return 'Your code ended'
    case 'welcome_off':
      return 'Your welcome email is off'
    case 'photo_text':
      return 'The photo has words on it'
    case 'signups_waiting':
      return 'Emails are waiting for Klaviyo'
    default:
      return 'Needs your attention'
  }
}
