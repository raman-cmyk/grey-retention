import type { Route } from 'next'
import Link from 'next/link'
import { ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { mayFix, type Need, type NeedKey } from '@/features/needs/registry'
import { KeepFresh } from '@/features/strategy/refresh'
import type { SetupView } from './flow'
import type { SetupPlace } from './flow-model'
import { finishSetup } from './setup-actions'
import type { SetupExtras } from './setup-page'
import {
  NotRead,
  OwnerOnly,
  PageEnd,
  Panel,
  setupPath,
  StateWords,
  Title,
  type PanelState
} from './setup-parts'
import styles from './setup.module.css'

/**
 * The end of setup (ONB-NEW-001): what GROS has and what it still needs,
 * from the one list of needs, then where to start. Nothing here is a test
 * that did not run: each line is that need's own state and words.
 */
const states: Record<Need['state'], [PanelState, string]> = {
  ready: ['ok', 'Ready'],
  stand_in: ['none', 'Works without it'],
  needs_you: ['needs', 'Needs you'],
  checking: ['wait', 'Checking']
}

/** The step where a need is settled; the others keep their own place. */
const fixedIn: Partial<Record<NeedKey, SetupPlace>> = {
  klaviyo: 'connect',
  website: 'connect',
  logo: 'look',
  colors: 'look',
  product: 'products',
  customers: 'customers',
  angles: 'angles',
  voice: 'words',
  offer_limit: 'offers',
  codes: 'offers',
  rivals: 'rivals',
  claude: 'claude'
}

function NeedRow({ need, owner }: { need: Need; owner: boolean }) {
  const [state, words] = states[need.state]
  const place = fixedIn[need.key]
  const open =
    need.state === 'needs_you' && mayFix(need, owner ? 'owner' : 'staff')
  return (
    <li className={styles.row}>
      <span className={styles.rowWords}>
        <strong>{need.label}</strong>
        <span>{need.detail}</span>
      </span>
      <span className={styles.rowEnd}>
        <StateWords state={state} words={words} />
        {open && (place || need.fix) ? (
          <ButtonLink
            href={place ? setupPath(place) : need.fix!.href}
            label={need.fix?.label ?? 'Open'}
            spoken={`${need.fix?.label ?? 'Open'}: ${need.label}`}
            kind="outline"
            size="row"
          />
        ) : null}
      </span>
    </li>
  )
}

export function CheckStep({
  view,
  extras
}: {
  view: SetupView
  extras: SetupExtras
}) {
  const flow = view.flow!
  const left = flow.steps.filter((s) => !s.done && s.key !== 'check')
  const needs = extras.needs
  const groups = needs
    ? ([
        [
          'emails',
          'Emails',
          undefined,
          needs.filter((n) => n.powers.includes('emails'))
        ],
        [
          'popups',
          'Popups',
          'Emails don’t wait for this',
          needs.filter((n) => !n.powers.includes('emails'))
        ]
      ] as const)
    : []
  return (
    <>
      <Title text={left.length ? 'Almost ready' : 'Final check'} />
      {left.length ? (
        <Panel id="left" title="Before you finish">
          <ul className={styles.rows}>
            {left.map((s) => (
              <li key={s.key} className={styles.row}>
                <span className={styles.rowWords}>
                  <strong>{s.name}</strong>
                  <span>
                    {s.waiting
                      ? 'GROS is still reading. It opens when it’s ready'
                      : 'Not done yet'}
                  </span>
                </span>
                <span className={styles.rowEnd}>
                  <ButtonLink
                    href={setupPath(s.key)}
                    label="Open"
                    spoken={`Open: ${s.name}`}
                    kind="outline"
                    size="row"
                  />
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
      {left.some((s) => s.waiting) ? <KeepFresh /> : null}
      {needs === null || needs === undefined ? (
        <NotRead what="The check" />
      ) : (
        groups.map(([id, title, note, list]) =>
          list.length ? (
            <Panel key={id} id={id} title={title} note={note}>
              <ul className={styles.rows}>
                {list.map((n) => (
                  <NeedRow key={n.key} need={n} owner={view.owner} />
                ))}
              </ul>
            </Panel>
          ) : null
        )
      )}
      {!view.owner ? (
        <OwnerOnly />
      ) : (
        <PageEnd
          note={
            left.length
              ? 'Come back any time. What you did is saved'
              : 'What still needs you stays on Home'
          }
        >
          {left.length ? (
            <ButtonLink href="/home" label="Open Home" kind="outline" />
          ) : (
            <ActionButton action={finishSetup} label="Finish" />
          )}
        </PageEnd>
      )}
    </>
  )
}

const guide: { title: string; about: string; href: Route }[] = [
  {
    title: 'Plan your next 15 days',
    about: 'Pick your days and let GROS fill the plan',
    href: '/plan' as Route
  },
  {
    title: 'Check and change an email',
    about: 'Edit words, photos and products before it goes out',
    href: '/plan' as Route
  },
  {
    title: 'Put an email in Klaviyo',
    about: 'Send the draft over, then schedule it yourself',
    href: '/plan' as Route
  },
  {
    title: 'Launch your first popup',
    about: 'Add the GROS line, pick the offer and go live',
    href: '/popups' as Route
  },
  {
    title: 'Read your results',
    about: 'See what sold and what GROS learned from it',
    href: '/results' as Route
  },
  {
    title: 'Fix something that’s missing',
    about: 'What to do when GROS says it needs you',
    href: '/brand#needs' as Route
  }
]

export function ReadyStep({
  view,
  extras
}: {
  view: SetupView
  extras: SetupExtras
}) {
  const line = extras.needs?.find((n) => n.key === 'store_line')
  const claude = extras.claude?.connected
  return (
    <>
      <Title text="GROS is ready" />
      <div className={styles.starts}>
        <section className={styles.start} data-main="true">
          <StateWords state="ok" words="Ready" />
          <h2>Plan next 15 days</h2>
          <p>Emails for your next 15 days, from what you just confirmed.</p>
          <ButtonLink href="/plan" label="Plan my emails" />
        </section>
        <section className={styles.start}>
          <StateWords
            state={line?.state === 'ready' ? 'ok' : 'none'}
            words={line?.state === 'ready' ? 'Ready' : '1 thing left'}
          />
          <h2>First popup</h2>
          <p>
            {line?.state === 'ready'
              ? 'It gives each shopper the offer you chose.'
              : 'You add the GROS line to your store when you make it.'}
          </p>
          <ButtonLink
            href={
              (line?.state === 'needs_you' && line.fix?.href.includes('/ready')
                ? line.fix.href
                : '/popups/new') as Route
            }
            label={
              line?.state === 'needs_you' && line.fix?.href.includes('/ready')
                ? 'Add the line'
                : 'Make my popup'
            }
            kind="outline"
          />
        </section>
        <section className={styles.start}>
          <StateWords
            state={claude ? 'ok' : 'none'}
            words={claude ? 'On' : 'Not connected'}
          />
          <h2>Designs by Claude</h2>
          <p>Your own Claude designs emails from the plan.</p>
          <ButtonLink
            href={claude ? ('/settings/claude' as Route) : setupPath('claude')}
            label={claude ? 'See the schedule' : 'Connect Claude'}
            kind="outline"
          />
        </section>
      </div>
      <Panel id="guide" title="How to use GROS">
        <ol className={styles.guide}>
          {guide.map((g, i) => (
            <li key={g.title}>
              <Link href={g.href}>
                <span aria-hidden="true">{i + 1}</span>
                <span className={styles.rowWords}>
                  <strong>{g.title}</strong>
                  <span>{g.about}</span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </Panel>
      <PageEnd note={view.brand?.domain}>
        <ButtonLink href="/home" label="Open Home" kind="outline" />
      </PageEnd>
    </>
  )
}
