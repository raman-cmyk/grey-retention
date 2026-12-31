'use client'

import type { Route } from 'next'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { usePressed } from '@/components/ui/use-pressed'
import {
  currencyDigits,
  formatCount,
  formatMoney
} from '@/features/klaviyo-data/summary'
import { bareDocument } from '../bare-document'
import { buildPopup } from '../build'
import { offerCode, type PopupContent } from '../content'
import { Answer } from '../controls'
import { minDays, minViews } from '../experiment'
import { PreviewThumb } from '../preview-frame'
import { popupSteps } from '../steps'
import { StudioDialog } from '../studio-dialog'
import studio from '../studio.module.css'
import { startOfferTest, stopOfferTest, takeTestedOffer } from './actions'
import {
  biggerDiscountWon,
  daysIn,
  givenId,
  problemWords,
  secondContent,
  sideLabel,
  waitingWords,
  type SideKey,
  type SideOrders
} from './model'
import type { OfferTestResult, OfferTestView } from './read'
import styles from './offer-test.module.css'

/**
 * POP-OFFER-TEST-001: the owner tests his popup's offer against another one.
 * One window with three moments: choose the second offer, watch the running
 * test, read the answer. The popup changes only when he presses "Use".
 */
export function OfferTestScreen({
  view,
  chosen
}: {
  view: OfferTestView
  /** The second offer another page already picked. */
  chosen: string | null
}) {
  const last = view.ended[0] ?? null
  const [again, setAgain] = useState(!!chosen)
  if (view.running)
    return <RunningTest key={view.running.id} view={view} test={view.running} />
  if (last && !again)
    return <EndedTest view={view} test={last} onAgain={() => setAgain(true)} />
  return <NewTest view={view} chosen={chosen} />
}

/** One write at a time, with its error in the owner's words. */
function useWork() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const working = usePressed(pending)
  const [error, setError] = useState<string | null>(null)
  const run = (work: () => Promise<{ error?: string } | undefined>) =>
    start(async () => {
      setError(null)
      const result = await work()
      if (result?.error) setError(result.error)
      else router.refresh()
    })
  return { pending, working, error, run }
}

/** The popup at the moment its offer shows: a game's is after the game. */
function Picture({
  view,
  content,
  label
}: {
  view: OfferTestView
  content: PopupContent
  label: string
}) {
  const document = useMemo(
    () =>
      bareDocument(
        buildPopup(view.compiled, content, {
          brandName: view.brandName,
          mode: 'preview'
        }).document
      ),
    [view.compiled, view.brandName, content]
  )
  const steps = popupSteps(view.compiled, content)
  const step = steps.includes('won')
    ? 'won'
    : steps.includes('game')
      ? 'signup'
      : null
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!step) return
    const frame = () => box.current?.querySelector('iframe')?.contentWindow
    const say = (message: object) =>
      frame()?.postMessage({ gros: 'popup', v: 1, ...message }, '*')
    const onMessage = (event: MessageEvent) => {
      if (event.source === frame() && event.data?.type === 'ready')
        say({ type: 'preview_step', step, code: null })
    }
    window.addEventListener('message', onMessage)
    // It may have been ready before this page was.
    say({ type: 'preview_ready' })
    return () => window.removeEventListener('message', onMessage)
  }, [step, document])
  return (
    <div ref={box}>
      <PreviewThumb
        document={document}
        title={`Popup with ${label}`}
        height={300}
        viewportWidth={400}
        viewportHeight={640}
        className={styles.picture}
      />
    </div>
  )
}

function NewTest({
  view,
  chosen
}: {
  view: OfferTestView
  chosen: string | null
}) {
  const { choices, content, problem, popup } = view
  const [id, setId] = useState(
    choices.find((o) => givenId(o) === chosen) ? chosen : null
  )
  const offer = choices.find((o) => givenId(o) === id) ?? choices[0] ?? null
  const second = useMemo(
    () => (offer ? secondContent(content, offer) : null),
    [content, offer]
  )
  const { pending, working, error, run } = useWork()
  const codes = [content.offer, offer].some((o) => o && offerCode(o))
  return (
    <StudioDialog
      title="Test two offers"
      size="medium"
      closeHref={`/popups/${popup.id}`}
      foot={
        <>
          <div>
            <strong>Half of your visitors see each offer.</strong>
            <span>
              An answer takes {minDays} days or more, and about{' '}
              {formatCount(minViews * 2)} visitors.
            </span>
          </div>
          <button
            type="button"
            className={studio.dark}
            disabled={pending || !!problem || !offer}
            {...working('start')}
            onClick={() =>
              offer &&
              run(() =>
                startOfferTest({ popupId: popup.id, offerId: givenId(offer) })
              )
            }
          >
            Start test
          </button>
        </>
      }
    >
      <Answer error={error} />
      {problem ? (
        <div className={studio.card} data-tone="warn" role="status">
          <div>
            <strong>{problemWords[problem]}</strong>
          </div>
          {problem === 'changed' || problem === 'off' ? (
            <Link
              href={`/popups/${popup.id}/ready` as Route}
              scroll={false}
              className={studio.pill}
            >
              Go live
            </Link>
          ) : null}
        </div>
      ) : null}
      <div className={styles.sides}>
        <section aria-label="Your offer now">
          <header>
            <span>Now</span>
            <h2>{sideLabel(content.offer)}</h2>
          </header>
          <Picture
            view={view}
            content={content}
            label={sideLabel(content.offer)}
          />
        </section>
        <section aria-label="The offer to test">
          <header>
            <span>Against</span>
            {choices.length > 1 && offer ? (
              <select
                aria-label="Offer to test"
                value={givenId(offer)}
                disabled={pending}
                onChange={(e) => setId(e.target.value)}
              >
                {choices.map((o) => (
                  <option key={givenId(o)} value={givenId(o)}>
                    {sideLabel(o)}
                  </option>
                ))}
              </select>
            ) : (
              <h2>{offer ? sideLabel(offer) : 'No second offer'}</h2>
            )}
          </header>
          {offer && second ? (
            <Picture view={view} content={second} label={sideLabel(offer)} />
          ) : null}
        </section>
      </div>
      {view.ownWelcome && codes ? <OwnWelcome name={view.ownWelcome} /> : null}
    </StudioDialog>
  )
}

/** Klaviyo fills this in with the code each person was given. */
const codeTag = "{{ person|lookup:'GROS code' }}"

/** His own welcome email has one fixed code; GROS cannot change it. */
function OwnWelcome({ name }: { name: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className={studio.card} data-tone="warn">
      <div>
        <strong>Your own “{name}” email sends one code to everyone.</strong>
        <p>
          Put <code className={styles.tag}>{codeTag}</code> in it, so each
          person gets the code from their popup.
        </p>
      </div>
      <button
        type="button"
        className={studio.pill}
        onClick={() =>
          navigator.clipboard.writeText(codeTag).then(
            () => setCopied(true),
            () => setCopied(false)
          )
        }
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  )
}

const percent = (part: number, of: number) =>
  of ? `${Math.round((part / of) * 1000) / 10}%` : null

/** The two offers' numbers, side by side. */
function Sides({ test }: { test: OfferTestResult }) {
  const { orders } = test
  const money = (side: SideOrders) =>
    orders?.currency
      ? formatMoney({
          minor: Math.round(side.value * 10 ** currencyDigits(orders.currency)),
          currency: orders.currency
        })
      : null
  return (
    <div className={styles.sides}>
      {(['a', 'b'] as const satisfies readonly SideKey[]).map((key) => {
        const side = test[key]
        const rate = percent(side.signups, side.people)
        const bought = orders?.[key]
        return (
          <section
            key={key}
            aria-label={side.label}
            data-won={test.winner === key}
          >
            <header>
              <h2>{side.label}</h2>
              {test.winner === key ? (
                <span className={studio.status}>Better</span>
              ) : null}
            </header>
            <strong className={styles.rate}>{rate ?? '0%'}</strong>
            <span className={styles.rateWords}>signed up</span>
            <dl>
              <div>
                <dt>Visitors</dt>
                <dd>{formatCount(side.people)}</dd>
              </div>
              <div>
                <dt>Sign-ups</dt>
                <dd>{formatCount(side.signups)}</dd>
              </div>
              {bought ? (
                <>
                  <div>
                    <dt>Orders from them</dt>
                    <dd>{formatCount(bought.orders)}</dd>
                  </div>
                  {money(bought) ? (
                    <div>
                      <dt>Sales from them</dt>
                      <dd>{money(bought)}</dd>
                    </div>
                  ) : null}
                </>
              ) : null}
            </dl>
          </section>
        )
      })}
    </div>
  )
}

function RunningTest({
  view,
  test
}: {
  view: OfferTestView
  test: OfferTestResult
}) {
  const [asking, setAsking] = useState(false)
  const { pending, working, error, run } = useWork()
  const days = daysIn(test.startedAt)
  return (
    <StudioDialog
      title="Testing two offers"
      size="medium"
      closeHref={`/popups/${view.popup.id}`}
      foot={
        <>
          <div>
            <strong>
              {asking
                ? 'Stop this test?'
                : waitingWords({
                    startedAt: test.startedAt,
                    viewsA: test.a.people,
                    viewsB: test.b.people
                  })}
            </strong>
            <span>
              {asking
                ? `Every new visitor gets ${test.a.label} again. A stopped test cannot go on.`
                : days === 0
                  ? 'Started today'
                  : `Day ${days + 1}`}
            </span>
          </div>
          {view.canEdit ? (
            <div className={studio.footActions}>
              {asking ? (
                <button
                  type="button"
                  className={studio.grey}
                  disabled={pending}
                  onClick={() => setAsking(false)}
                >
                  Keep testing
                </button>
              ) : null}
              <button
                type="button"
                className={asking ? studio.dark : studio.grey}
                disabled={pending}
                {...working('stop')}
                onClick={() =>
                  asking
                    ? run(() => stopOfferTest(view.popup.id))
                    : setAsking(true)
                }
              >
                Stop test
              </button>
            </div>
          ) : null}
        </>
      }
    >
      <Answer error={error} />
      <Sides test={test} />
    </StudioDialog>
  )
}

function EndedTest({
  view,
  test,
  onAgain
}: {
  view: OfferTestView
  test: OfferTestResult
  onAgain: () => void
}) {
  const { pending, working, error, run } = useWork()
  // "Use" only what the popup does not give already and still may give.
  const usable =
    view.canEdit &&
    test.status !== 'stopped' &&
    view.choices.some((o) => sideLabel(o) === test.b.label)
  return (
    <StudioDialog
      title={
        test.status === 'stopped'
          ? 'Test stopped'
          : test.winner
            ? `${test[test.winner].label} did better`
            : 'Both offers did about the same'
      }
      size="medium"
      closeHref={`/popups/${view.popup.id}`}
      foot={
        <>
          <div>
            <strong>
              Your popup gives {sideLabel(view.content.offer)} now.
            </strong>
          </div>
          {view.canEdit ? (
            <div className={studio.footActions}>
              <button
                type="button"
                className={
                  usable && test.winner === 'b' ? studio.grey : studio.dark
                }
                disabled={pending}
                onClick={onAgain}
              >
                New test
              </button>
              {usable ? (
                <button
                  type="button"
                  className={test.winner === 'b' ? studio.dark : studio.grey}
                  disabled={pending}
                  {...working('use')}
                  onClick={() =>
                    run(() =>
                      takeTestedOffer({
                        popupId: view.popup.id,
                        testId: test.id
                      })
                    )
                  }
                >
                  Use {test.b.label}
                </button>
              ) : null}
            </div>
          ) : null}
        </>
      }
    >
      <Answer error={error} />
      {test.status === 'stopped' ? (
        <p className={styles.note}>{test.reason}</p>
      ) : null}
      <Sides test={test} />
      {biggerDiscountWon(test.winner, test.a, test.b) ? (
        <p className={styles.note}>
          The bigger discount got more sign-ups, but it also costs you more on
          every order.
        </p>
      ) : null}
    </StudioDialog>
  )
}
