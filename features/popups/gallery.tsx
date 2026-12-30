import type { Route } from 'next'
import {
  CircleHelp,
  Gamepad2,
  Mail,
  Plug,
  Smartphone,
  SquareMenu,
  Tag,
  Check,
  Lock,
  type LucideIcon
} from 'lucide-react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import styles from './studio.module.css'
import { NewPopup } from './new-popup'
import { bareDocument } from './bare-document'
import { PreviewThumb } from './preview-frame'
import { TurnOff } from './turn-off'
import { SeeSteps } from './walk-steps'

/** The brand's popups, and library styles previewed with the brand's look. */

/** One step a shopper sees, drawn as a small icon in the table. */
export type SeesStep = 'open' | 'game' | 'ask' | 'email' | 'phone' | 'reward'

export type PopupRow = {
  id: string
  name: string
  /** The state in full words (page-model); the row shows one word of it. */
  state: string
  /** The style and its version: "Nine-card reveal v2". */
  style: string
  /** The counts in words (page-model); the row shows the numbers. */
  counts: string
  /** POP-UX-201: "15% off · every page but checkout". */
  detail?: string
  /** What a shopper goes through, in order. */
  sees?: SeesStep[]
  /** Nothing is missing: it can go live. */
  ready?: boolean
  /** The popup's own picture, when the page has it. */
  preview?: string
  /** The code its last page shows, when it shows one. */
  code?: string | null
  /** POP-AUTO-103: "Testing now: Headline, 40% done". */
  testing?: string
  /** POP-AUTO-103: "+12% since launch". */
  lift?: string
  /** POP-AUTO-104: what needs the owner now, in one line. */
  alert?: string
}

export type GalleryItem = {
  id: string
  version?: number
  /** "Card game — most sign-ups for discount offers" (POP-AUTO-101). */
  bestFor?: string
  /** GROS's one recommendation for this store. */
  recommended?: boolean
  title: string
  description: string
  category: string
  tags: string[]
  coverUrl: string | null
  /** The style filled with this brand's look (or a sample store). */
  preview: string
  code: string | null
  /** What this style still needs from the brand, in the owner's words. */
  missing: string[]
}

export type StateWord = 'Live' | 'Off' | 'Draft' | 'Archived' | 'Waiting'

/** One word for a popup's state, from page-model's full words. */
export function stateWord(state: string): StateWord {
  if (state.startsWith('Live')) return 'Live'
  if (state.startsWith('Waiting')) return 'Waiting'
  if (state.startsWith('Draft')) return 'Draft'
  if (state.startsWith('Archived')) return 'Archived'
  return 'Off'
}

/** The three numbers of a row, from page-model's count words. */
export function rowNumbers(counts: string): {
  views: string
  signups: string
  rate: string
} {
  const m = /^(\S+) views · (\S+) sign-ups · (\S+) converted$/.exec(counts)
  if (!m) return { views: '0', signups: '0', rate: '—' }
  const n = (s: string) => {
    const v = Number(s.replace(/,/g, ''))
    return Number.isFinite(v) ? v.toLocaleString('en-GB') : s
  }
  return { views: n(m[1]!), signups: n(m[2]!), rate: m[3]! }
}

const seesIcons: Record<SeesStep, { Icon: LucideIcon; words: string }> = {
  open: { Icon: SquareMenu, words: 'small button' },
  game: { Icon: Gamepad2, words: 'game' },
  ask: { Icon: CircleHelp, words: 'questions' },
  email: { Icon: Mail, words: 'email' },
  phone: { Icon: Smartphone, words: 'phone number' },
  reward: { Icon: Tag, words: 'code' }
}

function Sees({ steps }: { steps: SeesStep[] }) {
  return (
    <span className={styles.sees}>
      <span className="sr-only">
        {steps.map((s) => seesIcons[s].words).join(', then ')}
      </span>
      {steps.map((s, i) => {
        const { Icon } = seesIcons[s]
        return (
          <span key={s} aria-hidden="true" className={styles.sees}>
            {i > 0 ? <i /> : null}
            <Icon size={18} />
          </span>
        )
      })}
    </span>
  )
}

/** The status pill's word: a finished draft is "Ready". */
export function statusWord(p: Pick<PopupRow, 'state' | 'ready'>) {
  const word = stateWord(p.state)
  return word === 'Draft' && p.ready ? 'Ready' : word
}

/** What a row's one button does. */
export function rowAction(p: Pick<PopupRow, 'id' | 'state' | 'ready'>): {
  label: string
  href: string
} {
  const word = statusWord(p)
  if (word === 'Ready')
    return { label: 'Go live', href: `/popups/${p.id}/ready` }
  if (word === 'Draft') return { label: 'Finish it', href: `/popups/${p.id}` }
  if (word === 'Off') return { label: 'Turn on', href: `/popups/${p.id}/ready` }
  return { label: 'Open', href: `/popups/${p.id}` }
}

function PopupTable({
  popups,
  canEdit,
  broken = false
}: {
  popups: PopupRow[]
  canEdit: boolean
  /** Klaviyo stopped working: nothing new can go live. */
  broken?: boolean
}) {
  return (
    <div className={styles.scroll}>
      <table className={styles.table} aria-label="Your popups">
        <thead className={broken ? 'sr-only' : undefined}>
          <tr>
            <th>
              <span className="sr-only">Picture</span>
            </th>
            <th>Popup</th>
            {broken ? null : <th>Shopper sees</th>}
            <th>Status</th>
            <th>{broken ? 'Now' : 'Results'}</th>
            <th>
              <span className="sr-only">Action</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {popups.map((p) => {
            const word = statusWord(p)
            const live = word === 'Live'
            const n = rowNumbers(p.counts)
            const seen = Number(n.views.replace(/,/g, '')) > 0
            const signed = Number(n.signups.replace(/,/g, '')) > 0
            const action = broken
              ? { label: 'Open', href: `/popups/${p.id}` }
              : rowAction(p)
            return (
              <tr key={p.id}>
                <td>
                  {p.preview ? (
                    <SeeSteps
                      look="picture"
                      name={p.name}
                      document={p.preview}
                      code={p.code}
                    >
                      <PreviewThumb
                        document={bareDocument(p.preview)}
                        title={`${p.name} preview`}
                        height={84}
                        viewportWidth={700}
                        viewportHeight={560}
                        className={styles.thumb}
                      />
                    </SeeSteps>
                  ) : (
                    <div className={styles.thumb} style={{ height: 84 }} />
                  )}
                </td>
                <td>
                  <span className={styles.rowName}>
                    <strong>{p.name}</strong>
                    {p.alert ? (
                      <span className={styles.rowAlert}>{p.alert}</span>
                    ) : (
                      <span>{p.testing ?? p.detail ?? p.style}</span>
                    )}
                  </span>
                </td>
                {broken ? null : (
                  <td>{p.sees?.length ? <Sees steps={p.sees} /> : null}</td>
                )}
                <td>
                  <span
                    className={styles.status}
                    data-live={live}
                    title={p.state}
                  >
                    {word}
                  </span>
                </td>
                <td className={styles.numbers}>
                  {broken ? (
                    live ? (
                      'Still collecting emails'
                    ) : (
                      'Can go live after you reconnect'
                    )
                  ) : seen || signed ? (
                    <>
                      <b>{n.signups}</b>{' '}
                      {n.signups === '1' ? 'email' : 'emails'}
                      {n.rate === '—' ? '' : ` · ${n.rate} sign up`}
                      {p.lift ? <br /> : null}
                      {p.lift}
                    </>
                  ) : live ? (
                    'No visitors yet'
                  ) : (
                    'Not live yet'
                  )}
                </td>
                <td>
                  <span className={styles.rowActions}>
                    <Link
                      href={action.href as Route}
                      scroll={false}
                      className={styles.rowButton}
                      aria-label={`${action.label}: ${p.name}`}
                    >
                      {action.label}
                    </Link>
                    {broken && live && canEdit ? <TurnOff id={p.id} /> : null}
                  </span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** The Popups page: make one, start from a design, and your popups. */
export function PopupsScreen({
  popups,
  gallery,
  canEdit,
  askOffer = null
}: {
  popups: PopupRow[]
  gallery: GalleryItem[]
  canEdit: boolean
  /** What new visitors get is not chosen yet, or it ended. */
  askOffer?: 'unset' | 'gone' | null
}) {
  const emails = popups.reduce(
    (sum, p) => sum + Number(rowNumbers(p.counts).signups.replace(/,/g, '')),
    0
  )
  return (
    <div className={styles.page}>
      {askOffer && canEdit ? (
        <section className={styles.ask} aria-labelledby="ask-offer-title">
          <div>
            <h2 id="ask-offer-title">
              {askOffer === 'gone'
                ? 'Your new visitor offer has ended'
                : 'What do new visitors get?'}
            </h2>
            <p>
              {askOffer === 'gone'
                ? 'Choose another, so your popups have something to give.'
                : 'Choose it once. Every new popup gives it.'}
            </p>
          </div>
          <Link href={'/brand/offers?edit=1' as Route} className={styles.dark}>
            Choose offer
          </Link>
        </section>
      ) : null}
      <NewPopup gallery={gallery} canEdit={canEdit} />
      {popups.length ? (
        <section className={styles.panel} aria-labelledby="your-popups-title">
          <div className={styles.panelHead}>
            <h2 id="your-popups-title">Your popups</h2>
            {emails > 0 ? (
              <span className={styles.total}>
                <b>
                  {emails.toLocaleString('en-GB')} new{' '}
                  {emails === 1 ? 'email' : 'emails'}
                </b>{' '}
                so far
              </span>
            ) : null}
          </div>
          <PopupTable popups={popups} canEdit={canEdit} />
        </section>
      ) : null}
    </div>
  )
}

/** Klaviyo was never connected: the builder stays closed. */
export function PopupsConnect({ connectHref }: { connectHref: string }) {
  const reasons = [
    [Mail, 'Saves new emails', 'Every sign-up lands in the list you choose.'],
    [Tag, 'Sends the code', 'A welcome email goes out with the discount.'],
    [
      Check,
      'Spots clashes',
      'GROS checks your other popups and flows before you go live.'
    ]
  ] as const
  return (
    <div className={styles.page}>
      <section className={styles.hero}>
        <h2>Connect Klaviyo to build popups</h2>
        <p>
          Every popup collects emails, and Klaviyo is where they go. Connect it
          once and the builder opens.
        </p>
        <Link href={connectHref as Route} className={styles.dark}>
          Connect Klaviyo
        </Link>
      </section>
      <ul className={styles.reasons} aria-label="What GROS uses Klaviyo for">
        {reasons.map(([Icon, title, words]) => (
          <li key={title}>
            <Icon size={24} aria-hidden="true" />
            <span>
              <strong>{title}</strong>
              {words}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * Klaviyo stopped working while there are popups: a live one stays live
 * and in reach (open it, turn it off), only building waits.
 */
export function PopupsDisconnected({
  popups,
  waiting,
  canEdit,
  connectHref
}: {
  popups: PopupRow[]
  /** Sign-ups kept in GROS that have not reached Klaviyo. */
  waiting: number
  canEdit: boolean
  connectHref: string
}) {
  return (
    <div className={styles.page}>
      <h2 className={styles.pageTitle}>Popups</h2>
      <section className={styles.broken} aria-labelledby="klaviyo-broken">
        <span className={styles.brokenIcon} aria-hidden="true">
          <Plug size={24} />
        </span>
        <div>
          <h2 id="klaviyo-broken">Klaviyo is not connected</h2>
          <p>
            {waiting > 0
              ? `${waiting.toLocaleString('en-GB')} new ${waiting === 1 ? 'email is' : 'emails are'} safe in GROS. They go to Klaviyo by themselves when you reconnect.`
              : 'New emails stay safe in GROS and go to Klaviyo by themselves when you reconnect.'}
          </p>
        </div>
        <Link href={connectHref as Route} className={styles.dark}>
          Reconnect Klaviyo
        </Link>
      </section>
      <section className={styles.panel} aria-labelledby="your-popups-title">
        <div className={styles.panelHead}>
          <h2 id="your-popups-title">Your popups</h2>
        </div>
        <PopupTable popups={popups} canEdit={canEdit} broken />
      </section>
      <p className={styles.locked}>
        <Lock size={22} aria-hidden="true" />
        Reconnect Klaviyo to build a new popup
      </p>
    </div>
  )
}
