import type { Route } from 'next'
import { ChevronDown } from 'lucide-react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import styles from './editor.module.css'
import type { PopupEditorView } from './page-model'
import studio from './studio.module.css'

const number = (n: number) => n.toLocaleString('en-GB')

/**
 * POP-UX-201: a live popup's results, folded to one line while the owner
 * chats: who saw it, new emails, how many sign up, and what they answered.
 */
export function PopupResults({
  view,
  open,
  setOpen
}: {
  view: Pick<
    PopupEditorView,
    'popup' | 'stats' | 'answers' | 'alerts' | 'lift' | 'testing' | 'tested'
  >
  open: boolean
  setOpen: (open: boolean) => void
}) {
  const views = view.stats?.views ?? 0
  const emails = view.stats?.submissions ?? 0
  const rate = views
    ? `${Math.round((emails / views) * 1000) / 10}%`
    : 'Not yet'
  const answers = view.answers.filter((q) => q.answers.some((a) => a.count > 0))
  const tested = !!view.lift || !!view.testing || view.tested > 0
  return (
    <div className={styles.details}>
      {view.alerts.map((a) => (
        <div
          key={a.kind}
          className={studio.card}
          data-tone="bad"
          role="region"
          aria-label="Needs your attention"
        >
          <div>
            <strong>{alertTitle(a.kind)}</strong>
            <p>{a.message}</p>
          </div>
          {a.kind === 'signups_waiting' ? (
            <Link href={'/connections' as Route} className={studio.pillDark}>
              Connect Klaviyo
            </Link>
          ) : a.kind === 'not_showing' ? (
            <Link
              href={`/popups/${view.popup.id}/ready?line=1` as Route}
              className={studio.pillDark}
            >
              Show me the line
            </Link>
          ) : null}
        </div>
      ))}
      <button
        type="button"
        className={styles.detailsBar}
        aria-expanded={open}
        aria-controls="popup-results"
        onClick={() => setOpen(!open)}
      >
        <span>Results</span>
        <span className={styles.summary}>
          {open
            ? ''
            : `${number(views)} saw it · ${number(emails)} new emails${views ? ` · ${rate} sign up` : ''}`}
        </span>
        <ChevronDown size={18} aria-hidden="true" />
      </button>
      <div id="popup-results" className={styles.results} hidden={!open}>
        <dl className={styles.stats}>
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
            {view.lift ? <dd className={styles.lift}>{view.lift}</dd> : null}
          </div>
        </dl>
        {tested ? (
          <Link
            href={`/popups/${view.popup.id}/tests` as Route}
            className={styles.testsLink}
          >
            See what GROS tested
          </Link>
        ) : null}
        {answers.map((q) => {
          const total = q.answers.reduce((n, a) => n + a.count, 0)
          return (
            <section key={q.question} className={styles.told}>
              <h2>What they told you</h2>
              <p>{q.question}</p>
              <ul>
                {q.answers.map((a) => {
                  const share = Math.round((a.count / total) * 100)
                  return (
                    <li key={a.answer}>
                      <strong>{a.answer}</strong>
                      <span aria-hidden="true">
                        <i style={{ width: `${share}%` }} />
                      </span>
                      <b>{share}%</b>
                      <small>
                        {number(a.count)} {a.count === 1 ? 'person' : 'people'}
                      </small>
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}
      </div>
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
