import type { Route } from 'next'
import { Check } from 'lucide-react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import type { PopupTests } from './data'
import { testingWords } from './experiment'
import { winnerOf } from './offer-test/model'
import { StudioDialog } from './studio-dialog'
import styles from './studio.module.css'

const areas: Record<string, string> = {
  headline: 'Headline',
  photo: 'Photo',
  button: 'Button',
  timing: 'Timing',
  teaser: 'The small button',
  offer: 'Offer'
}

const rate = (signups: number, views: number) =>
  views ? `${Math.round((signups / views) * 1000) / 10}%` : null

const outcome = { won: 'Kept', lost: 'Kept yours', stopped: 'Stopped early' }
/** POP-OFFER-TEST-001: a test of two offers is an answer, nothing was kept. */
const outcomeOf = (h: PopupTests['history'][number]) => {
  if (h.area !== 'offer' || h.status === 'stopped') return outcome[h.status]
  const winner = winnerOf(h.status, h.probability ?? null)
  if (!winner) return 'About the same'
  return `${h.offers?.[winner].label ?? 'One offer'} did better`
}

/** POP-UX-201: what GROS may change, how it stays safe, and what it learned. */
export function TestsScreen({
  popup,
  tests,
  lift
}: {
  popup: { id: string; name: string }
  tests: PopupTests | null
  lift: string | null
}) {
  const history = tests?.history ?? []
  const own = history.filter((h) => h.area !== 'offer')
  const won = own.filter((h) => h.status === 'won').length
  const name = (area: string) =>
    area === 'offer' ? (
      <Link
        href={`/popups/${popup.id}/offer-test` as Route}
        scroll={false}
        className="underline"
      >
        {areas.offer}
      </Link>
    ) : (
      (areas[area] ?? 'A change')
    )
  return (
    <StudioDialog
      title={`GROS optimizes ${popup.name}`}
      size="large"
      closeHref={`/popups/${popup.id}`}
    >
      <div className={styles.columns}>
        <div className={styles.checks}>
          <section className={styles.testCard} aria-labelledby="may-change">
            <h2 id="may-change">What GROS can change</h2>
            <ul>
              {[
                ['Headline and button', 'Shorter, warmer or clearer words'],
                ['Photo', 'Only clean photos from your store'],
                ['Timing', 'When it opens'],
                ['The small button', 'Its words and corner'],
                ['Discount', 'Never. Only you can change it']
              ].map(([name, words]) => (
                <li key={name}>
                  <strong>{name}</strong>
                  <span>{words}</span>
                </li>
              ))}
            </ul>
          </section>
          <section className={styles.testCard} aria-labelledby="stays-safe">
            <h2 id="stays-safe">How GROS stays safe</h2>
            <ul className={styles.safe}>
              {[
                'One change at a time, up to 4 weeks',
                'Keeps it only if more people sign up',
                'Undoes it by itself if nobody signs up'
              ].map((words) => (
                <li key={words}>
                  <span className={styles.mark} aria-hidden="true">
                    <Check size={13} strokeWidth={3} />
                  </span>
                  {words}
                </li>
              ))}
            </ul>
          </section>
        </div>
        <div className={styles.checks}>
          <section className={styles.testTotal}>
            <h2>Sign-ups</h2>
            <strong>{lift ?? 'No winner yet'}</strong>
            <span>
              {own.length
                ? `${own.length} ${own.length === 1 ? 'test' : 'tests'} done, ${won} made it better`
                : 'The first test starts once enough people see your popup.'}
            </span>
          </section>
          <section className={styles.testCard} aria-labelledby="what-changed">
            <h2 id="what-changed">What GROS tested</h2>
            <ul>
              {tests?.running ? (
                <li>
                  <div>
                    <strong>{name(tests.running.area)}</strong>
                    <span>{tests.running.summary}</span>
                  </div>
                  <div className={styles.testResult}>
                    <span className={styles.status}>Testing</span>
                    <span>{testingWords(tests.running)}</span>
                  </div>
                </li>
              ) : null}
              {history.map((h) => {
                const before = rate(h.signupsA, h.viewsA)
                const after = rate(h.signupsB, h.viewsB)
                return (
                  <li key={`${h.endedAt}-${h.summary}`}>
                    <div>
                      <strong>{name(h.area)}</strong>
                      <span>{h.summary}</span>
                    </div>
                    <div className={styles.testResult}>
                      <span
                        className={styles.status}
                        data-won={h.status === 'won'}
                      >
                        {outcomeOf(h)}
                      </span>
                      {before && after ? (
                        <span>
                          {before} → {after}
                        </span>
                      ) : null}
                    </div>
                  </li>
                )
              })}
              {!tests?.running && !history.length ? (
                <li>
                  <span>Nothing yet.</span>
                </li>
              ) : null}
            </ul>
          </section>
        </div>
      </div>
    </StudioDialog>
  )
}
