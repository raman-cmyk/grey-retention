'use client'

import { usePressed } from '@/components/ui/use-pressed'
import type { Route } from 'next'
import { useCallback, useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowRight, Bell, Check, Mail, Sparkles, Undo2 } from 'lucide-react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { FixHere } from '@/features/needs/fix-here'
import { needFrom } from '@/features/needs/missing'
import {
  checkInstall,
  goLivePopup,
  makeWelcomeEmail,
  setPopupAudience,
  turnOnWelcomeEmail,
  type GoLiveAnswer
} from './actions'
import { bareDocument } from './bare-document'
import { Answer } from './controls'
import { FitCheck, type FitResult } from './fit-check'
import { PreviewThumb, StorePage } from './preview-frame'
import { canGoLive, type ReadyItem } from './ready'
import type { ReadyView } from './ready-model'
import {
  checkKlaviyoPopups,
  checkStorePages,
  readyLine,
  type KlaviyoPopupsAnswer,
  type LineAnswer,
  type StorePagesAnswer
} from './store-check-actions'
import { StudioDialog } from './studio-dialog'
import { SeeSteps } from './walk-steps'
import type { Audience } from './audience'
import { WhoSees } from './who-sees'
import styles from './studio.module.css'

/**
 * POP-UX-201: the last step. When another popup is live the owner agrees to
 * swap it first; then GROS checks the store, the owner's Klaviyo and the
 * popup itself (each check is a real look, ticked when it is really done);
 * then Go live, and the line to paste when the store does not have it yet.
 */
export function ReadyScreen({
  view,
  line = false
}: {
  view: ReadyView
  /** Opened from "your popup stopped showing": the line first. */
  line?: boolean
}) {
  const live = view.popup.status === 'published'
  const changed =
    live &&
    view.popup.publishedRevision != null &&
    view.popup.revision > view.popup.publishedRevision
  const [replacing, setReplacing] = useState<{ id: string; name: string }[]>(
    view.others
  )
  const [agreed, setAgreed] = useState(view.others.length === 0)
  const [screen, setScreen] = useState<'check' | 'line' | 'live'>(
    line || (live && !changed && !view.install.seenAt)
      ? 'line'
      : live && !changed
        ? 'live'
        : 'check'
  )
  const [done, setDone] = useState<GoLiveAnswer>({})
  const [skipLine, setSkipLine] = useState(false)
  if (!agreed && screen === 'check')
    return (
      <ReplaceScreen
        view={view}
        others={replacing}
        onAgree={() => setAgreed(true)}
      />
    )
  if (screen === 'line')
    return (
      <LineScreen
        live={live || !!done.live}
        popupId={view.popup.id}
        onChecked={() => setScreen(live || done.live ? 'live' : 'check')}
        onSkip={() => {
          setSkipLine(true)
          setScreen(live || done.live ? 'live' : 'check')
        }}
      />
    )
  if (screen === 'live')
    return (
      <LiveScreen
        view={view}
        warning={done.warning}
        seen={!!view.install.seenAt || !!done.installed}
        onLine={() => setScreen('line')}
      />
    )
  return (
    <CheckScreen
      view={view}
      changed={changed}
      replacing={replacing}
      skipLine={skipLine}
      onLine={() => setScreen('line')}
      onOthers={(others) => {
        setReplacing(others)
        setAgreed(false)
      }}
      onLive={(result, lineFound) => {
        setDone({ ...result, installed: result.installed || lineFound })
        setScreen(result.installed || lineFound ? 'live' : 'line')
      }}
    />
  )
}

/** "Go live with Holiday gift?": one popup at a time. */
function ReplaceScreen({
  view,
  others,
  onAgree
}: {
  view: ReadyView
  others: { id: string; name: string }[]
  onAgree: () => void
}) {
  const names = others.map((o) => o.name).join(', ')
  return (
    <StudioDialog
      title={`Go live with ${view.popup.name}?`}
      foot={
        <>
          <div>
            <strong>Your store shows one popup at a time.</strong>
            <span>
              GROS checks your store first. Turn the old one back on any time.
            </span>
          </div>
          <div className={styles.footActions}>
            <Link
              href={'/popups' as Route}
              scroll={false}
              className={styles.grey}
            >
              Keep the old one
            </Link>
            <button
              type="button"
              className={styles.dark}
              disabled={!view.canEdit}
              onClick={onAgree}
            >
              Check and go live
            </button>
          </div>
        </>
      }
    >
      <div className={styles.swap}>
        <div>
          <span className={styles.swapHead}>
            {names}
            <span className={styles.status}>Turns off</span>
          </span>
          {view.otherDocument ? (
            <PreviewThumb
              document={bareDocument(view.otherDocument)}
              title={`${names} preview`}
              height={280}
              viewportWidth={400}
              viewportHeight={640}
              className={styles.swapPicture}
            />
          ) : null}
        </div>
        <ArrowRight size={22} aria-hidden="true" />
        <div data-new="true">
          <span className={styles.swapHead}>
            {view.popup.name}
            <span className={styles.status} data-live="true">
              Goes live
            </span>
          </span>
          <PreviewThumb
            document={bareDocument(view.document)}
            title={`${view.popup.name} preview`}
            height={280}
            viewportWidth={400}
            viewportHeight={640}
            className={styles.swapPicture}
          />
        </div>
      </div>
    </StudioDialog>
  )
}

type CheckState = 'ok' | 'bad' | 'note' | 'busy'
type CheckRow = { name: string; state: CheckState; detail: string }

/** One row from the popup's own checklist items: the worst one speaks. */
function rowOf(name: string, items: ReadyItem[], ok: string): CheckRow {
  const bad = items.find((i) => i.state === 'fix')
  if (bad) return { name, state: 'bad', detail: bad.value }
  if (items.some((i) => i.state === 'checking'))
    return { name, state: 'busy', detail: 'Opening it on both screens' }
  const note = items.find((i) => i.state === 'note')
  if (note) return { name, state: 'note', detail: note.value }
  return { name, state: 'ok', detail: ok }
}

function CheckScreen({
  view,
  changed,
  replacing,
  skipLine,
  onLine,
  onOthers,
  onLive
}: {
  view: ReadyView
  changed: boolean
  replacing: { id: string; name: string }[]
  skipLine: boolean
  onLine: () => void
  onOthers: (others: { id: string; name: string }[]) => void
  onLive: (result: GoLiveAnswer, lineFound: boolean) => void
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const working = usePressed(pending)
  const [answer, setAnswer] = useState<GoLiveAnswer>({})
  const [fit, setFit] = useState<FitResult>('checking')
  const [store, setStore] = useState<StorePagesAnswer | null>(null)
  const [klaviyo, setKlaviyo] = useState<KlaviyoPopupsAnswer | null>(null)
  // What the owner decided about each other popup.
  const [turnOff, setTurnOff] = useState<string[]>([])
  const [keep, setKeep] = useState<string[]>([])
  // GROS could not make a sign-up list: the owner picks one of his own.
  const [pickList, setPickList] = useState<{ id: string; name: string }[]>([])
  const [listId, setListId] = useState('')
  const [run, setRun] = useState(0)
  /** The missing thing whose way on is open. */
  const [fixing, setFixing] = useState<'line' | 'klaviyo' | null>(null)
  // Who sees it: saved at once, so leaving to fix something keeps it. What
  // the server says wins as soon as it knows of this choice or a later one.
  const [saving, startSaving] = useTransition()
  const [chosen, setChosen] = useState<{
    hideFrom: Audience[] | undefined
    revision: number
  } | null>(null)
  const ahead =
    chosen && (saving || chosen.revision > view.popup.revision) ? chosen : null
  const audience = ahead
    ? { ...view.audience, hideFrom: ahead.hideFrom }
    : view.audience
  const revision = Math.max(view.popup.revision, chosen?.revision ?? 0)
  const chooseAudience = (hideFrom: Audience[] | undefined) => {
    setAnswer({})
    setChosen({ hideFrom, revision })
    startSaving(async () => {
      const result: { error?: string; revision?: number } =
        await setPopupAudience({
          id: view.popup.id,
          expected: revision,
          hideFrom
        }).catch(() => ({ error: 'That was not saved. Try again.' }))
      if (result.revision) setChosen({ hideFrom, revision: result.revision })
      else {
        setChosen(null)
        setAnswer({ error: result.error })
      }
      router.refresh()
    })
  }
  const { canEdit } = view
  const live = view.popup.status === 'published'
  useEffect(() => {
    if (!canEdit) return
    let active = true
    const noStore: StorePagesAnswer = { line: 'unknown', pages: 0, tools: [] }
    checkStorePages()
      .catch(() => noStore)
      .then((r) => active && setStore(r ?? noStore))
    checkKlaviyoPopups()
      .catch(() => null)
      .then((r) => active && setKlaviyo(r ?? { read: false, forms: [] }))
    return () => {
      active = false
    }
  }, [canEdit, run])
  const checkAgain = () => {
    setStore(null)
    setKlaviyo(null)
    setAnswer({})
    setRun(run + 1)
    router.refresh()
  }

  const items = view.items.map((item): ReadyItem => {
    if (item.id !== 'fits' || fit === 'checking') return item
    return fit === 'ok'
      ? { ...item, state: 'ok' }
      : {
          ...item,
          value: `Some words do not fit on ${fit.failed.join(' and ')}`,
          state: 'fix',
          fix: {
            label: 'Shorten the words',
            href: `/popups/${view.popup.id}` as Route
          }
        }
  })
  const pick = (...ids: ReadyItem['id'][]) =>
    items.filter((i) => ids.includes(i.id))
  const welcome = items.find((i) => i.id === 'welcome')
  const offer = items.find((i) => i.id === 'offer')
  const list = items.find((i) => i.id === 'list')

  const lineSeen = store?.line === 'found' || !!view.install.seenAt
  const lineMissing = !!store && store.line === 'missing' && !lineSeen
  // The registry's words for the line: not there, or not heard from. The
  // store is only heard from while a popup is live, and a line GROS just saw
  // is not quiet. A quiet line is only said; it never stops Go live.
  const heard =
    store?.line !== 'found' && (live || view.others.length > 0)
      ? (view.install.lastSeenAt ?? null)
      : null
  const lineNeed = needFrom('store_line', {
    storeLine: {
      installed: !lineMissing,
      lastSeenAt: heard,
      popupId: view.popup.id
    }
  })
  const lineQuiet =
    !!store && !lineMissing && lineSeen && lineNeed.state === 'needs_you'
  const openForms = (klaviyo?.forms ?? []).filter(
    (f) => !turnOff.includes(f.id) && !keep.includes(f.id)
  )
  const openTools = (store?.tools ?? []).filter((t) => !keep.includes(t))
  const busyLook = !store || !klaviyo

  const rows: CheckRow[] = [
    {
      name: 'GROS line',
      ...(lineQuiet
        ? { state: 'note', detail: lineNeed.detail }
        : lineSeen
          ? { state: 'ok', detail: 'It is in your store' }
          : !store
            ? { state: 'busy', detail: 'Looking for it in your store' }
            : lineMissing && !skipLine
              ? { state: 'bad', detail: lineNeed.detail }
              : {
                  state: 'note',
                  detail: lineMissing
                    ? 'You add it after this'
                    : 'GROS could not open your store'
                })
    },
    {
      name: 'Other popups',
      ...(busyLook
        ? { state: 'busy', detail: 'Looking in your store and Klaviyo' }
        : openForms.length + openTools.length
          ? {
              state: 'bad',
              detail: `Found ${[...openForms.map((f) => f.name), ...openTools].join(', ')}`
            }
          : !klaviyo.read && !store.pages
            ? { state: 'note', detail: 'GROS could not look for them' }
            : {
                state: store.pages && klaviyo.read ? 'ok' : 'note',
                detail: keep.length
                  ? 'You kept the other one on'
                  : store.pages
                    ? klaviyo.read
                      ? 'Only your new one'
                      : 'None found in your store. GROS could not look in Klaviyo'
                    : 'None in Klaviyo. GROS could not open your store'
              })
    },
    welcome
      ? {
          name: 'Welcome email',
          state:
            welcome.state === 'fix'
              ? 'bad'
              : welcome.state === 'ok'
                ? 'ok'
                : 'note',
          detail: welcome.value
        }
      : { name: 'Welcome email', state: 'ok', detail: 'No code to send' },
    {
      ...rowOf('Discount code', offer ? [offer] : [], offer?.value ?? '')
    },
    rowOf(
      'New popup',
      pick('fits', 'photo', 'logo', 'fonts', 'privacy', 'shows'),
      'Fits on laptop and phone'
    ),
    rowOf('Klaviyo list', list ? [list] : [], list?.value ?? '')
  ]
  const busy = rows.filter((r) => r.state === 'busy')
  const bad = rows.filter((r) => r.state === 'bad')
  const fixes = items.filter((i) => i.state === 'fix')
  const klaviyoItem = fixes.find((i) => i.need === 'klaviyo')
  const ready = canGoLive(items) && fit === 'ok' && !busy.length && !bad.length
  const others = [
    ...(klaviyo?.forms ?? []).map((f) => ({ ...f, tool: false })),
    ...(store?.tools ?? []).map((t) => ({ id: t, name: t, tool: true }))
  ]
  const undecided = openForms.length + openTools.length
  // Each problem is said once: beside its fix, or else in the list.
  const lineCard = canEdit && ((lineMissing && !skipLine) || lineQuiet)
  const listed = canEdit
    ? rows.filter(
        (r) =>
          r.state !== 'bad' &&
          !(r.name === 'GROS line' && lineCard) &&
          !(r.name === 'Other popups' && others.length && !busyLook) &&
          !(r.name === 'Welcome email' && (!welcome || welcome.action))
      )
    : rows
  const toFix =
    fixes.length + (undecided ? 1 : 0) + (lineMissing && !skipLine ? 1 : 0)

  const goLive = () =>
    start(async () => {
      setAnswer({})
      const result = await goLivePopup({
        id: view.popup.id,
        expected: revision,
        fit: 'ok',
        ...(replacing.length ? { replace: replacing.map((o) => o.id) } : {}),
        ...(turnOff.length ? { offForms: turnOff } : {}),
        ...(listId ? { listId } : {})
      })
      if (result.replace) {
        const { ids, names } = result.replace
        onOthers(ids.map((id, i) => ({ id, name: names[i] ?? 'Your popup' })))
        return
      }
      setAnswer(result)
      if (result.pickList?.length) {
        setPickList(result.pickList)
        setListId(result.pickList[0]!.id)
      }
      if (result.live) {
        onLive(result, lineSeen)
        router.refresh()
      }
    })
  const act = (action: (id: string) => Promise<GoLiveAnswer>) =>
    start(async () => {
      const result = await action(view.popup.id)
      setAnswer(result)
      if (!result.error) router.refresh()
    })

  return (
    <StudioDialog
      title="Check before going live"
      step={3}
      size="large"
      closeHref={`/popups/${view.popup.id}`}
      foot={
        <>
          <div>
            {changed ? (
              <strong>Your store still shows the version from before.</strong>
            ) : null}
          </div>
          {canEdit ? (
            <button
              type="button"
              className={styles.dark}
              disabled={
                pending || saving || !ready || view.popup.status === 'archived'
              }
              {...working('live')}
              onClick={goLive}
            >
              {busy.length
                ? 'GROS is checking'
                : bad.length
                  ? `Fix ${toFix} to go live`
                  : changed
                    ? 'Update live popup'
                    : 'Go live'}
            </button>
          ) : (
            <strong>View only</strong>
          )}
        </>
      }
    >
      <div className={styles.columns}>
        <StoreView view={view}>
          <WhoSees
            rules={audience}
            disabled={!canEdit || pending || saving}
            onChange={chooseAudience}
          />
        </StoreView>
        <div className={styles.checks}>
          <div className={styles.checksTop}>
            <h2 aria-live="polite">
              {busy.length
                ? 'Checking your store'
                : bad.length
                  ? `${toFix} ${toFix === 1 ? 'thing' : 'things'} to fix`
                  : 'Ready to go live'}
            </h2>
            {busy.length ? (
              <span>
                {rows.length - busy.length} of {rows.length}
              </span>
            ) : canEdit ? (
              <button
                type="button"
                className={styles.pill}
                disabled={pending}
                onClick={checkAgain}
              >
                Check again
              </button>
            ) : null}
          </div>
          <Answer error={answer.error} message={answer.message} />
          {pickList.length && canEdit ? (
            <label className={styles.field}>
              <span>Sign-ups go to</span>
              <select
                value={listId}
                disabled={pending}
                onChange={(e) => setListId(e.target.value)}
              >
                {pickList.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {lineCard ? (
            <Card
              tone={lineQuiet ? 'warn' : 'bad'}
              title={lineNeed.label}
              words={lineNeed.detail}
            >
              <button
                type="button"
                className={styles.pillDark}
                onClick={() => setFixing('line')}
              >
                {lineNeed.fix?.label}
              </button>
            </Card>
          ) : null}
          {others.length && canEdit && !busyLook ? (
            <div
              className={styles.others}
              data-tone={undecided ? 'bad' : undefined}
            >
              <div className={styles.othersTop}>
                <strong>
                  {others.length === 1
                    ? 'Another popup is on'
                    : `${others.length} other popups are on`}
                </strong>
                {openForms.length > 1 ? (
                  <button
                    type="button"
                    className={styles.pillDark}
                    onClick={() =>
                      setTurnOff([...turnOff, ...openForms.map((f) => f.id)])
                    }
                  >
                    Turn all off
                  </button>
                ) : null}
              </div>
              <ul aria-label="Other popups">
                {others.map((o) => {
                  const off = turnOff.includes(o.id)
                  const kept = keep.includes(o.id)
                  return (
                    <li key={o.id}>
                      <div>
                        <span>{o.name}</span>
                        {off || kept || o.tool ? (
                          <small>
                            {off
                              ? 'Turns off when you go live'
                              : kept
                                ? o.tool
                                  ? 'You turned it off'
                                  : 'Stays on'
                                : `If it shows a popup, turn it off in ${o.name}`}
                          </small>
                        ) : null}
                      </div>
                      {off || kept ? (
                        <button
                          type="button"
                          className={styles.quiet}
                          aria-label={`Undo for ${o.name}`}
                          onClick={() => {
                            setTurnOff(turnOff.filter((id) => id !== o.id))
                            setKeep(keep.filter((id) => id !== o.id))
                          }}
                        >
                          <Undo2 size={15} aria-hidden="true" />
                          Undo
                        </button>
                      ) : o.tool ? (
                        <button
                          type="button"
                          className={styles.quiet}
                          aria-label={`The ${o.name} popup is off`}
                          onClick={() => setKeep([...keep, o.id])}
                        >
                          It is off
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            className={styles.quiet}
                            aria-label={`Turn off ${o.name}`}
                            onClick={() => setTurnOff([...turnOff, o.id])}
                          >
                            Turn off
                          </button>
                          <button
                            type="button"
                            className={styles.quiet}
                            aria-label={`Keep ${o.name} on`}
                            onClick={() => setKeep([...keep, o.id])}
                          >
                            Keep
                          </button>
                        </>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          ) : null}
          {welcome?.action === 'make_welcome' && canEdit ? (
            <Card
              tone="warn"
              title="No welcome email for this code yet"
              words="Shoppers see the code on screen. GROS can make the email for you."
            >
              <button
                type="button"
                className={styles.pillDark}
                disabled={pending}
                {...working('make')}
                onClick={() => act(makeWelcomeEmail)}
              >
                Make the welcome email
              </button>
            </Card>
          ) : null}
          {welcome?.action === 'turn_on_welcome' && canEdit ? (
            <Card
              tone="warn"
              title="Your welcome email is ready"
              words="Once on, it goes to everyone added to this list in Klaviyo, not only popup sign-ups."
            >
              {view.isOwner ? (
                <button
                  type="button"
                  className={styles.pillDark}
                  aria-label="Turn on the welcome email"
                  {...working('on')}
                  disabled={pending}
                  onClick={() => act(turnOnWelcomeEmail)}
                >
                  Turn on
                </button>
              ) : (
                <span>The workspace owner turns it on.</span>
              )}
            </Card>
          ) : null}
          {fixes.map((i) =>
            i.fix && canEdit ? (
              <Card key={i.id} tone="bad" title={i.label} words={i.value}>
                {i.need ? (
                  <button
                    type="button"
                    className={styles.pillDark}
                    onClick={() => setFixing('klaviyo')}
                  >
                    {i.fix.label}
                  </button>
                ) : (
                  <Link href={i.fix.href} className={styles.pillDark}>
                    {i.fix.label}
                  </Link>
                )}
              </Card>
            ) : null
          )}
          <ul className={styles.list} aria-label="What GROS checks">
            {listed.map((r) => (
              <li key={r.name}>
                <span
                  className={styles.mark}
                  data-state={r.state}
                  aria-hidden="true"
                >
                  {r.state === 'ok' ? (
                    <Check size={13} strokeWidth={3} />
                  ) : r.state === 'busy' ? null : (
                    '!'
                  )}
                </span>
                <div>
                  <strong>
                    {r.name}
                    <span className="sr-only">
                      {r.state === 'ok'
                        ? ' (done)'
                        : r.state === 'bad'
                          ? ' (needs you)'
                          : r.state === 'busy'
                            ? ' (checking)'
                            : ''}
                    </span>
                  </strong>
                  <p>{r.detail}</p>
                </div>
                {r.name === 'GROS line' && r.state === 'note' && canEdit ? (
                  <button
                    type="button"
                    className={styles.quiet}
                    onClick={onLine}
                  >
                    Show the line
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <FitCheck view={view} onResult={setFit} />
      <FixHere
        open={fixing === 'line'}
        title={
          lineQuiet ? 'Check the GROS line' : 'Your store needs the GROS line'
        }
        reason={lineNeed.detail}
        // The popup is a saved row before this screen can open.
        saved="Your popup is saved"
        options={[
          {
            key: 'line',
            title: 'Add it to your store',
            detail: 'You paste one line, once',
            label: 'Show me the line',
            onChoose: onLine
          },
          {
            key: 'claude',
            title: 'Ask your Claude to add it',
            detail: 'Copy the request and paste it there',
            label: 'Copy it',
            onChoose: copyForClaude
          }
        ]}
        onClose={() => setFixing(null)}
      />
      {klaviyoItem?.fix ? (
        <FixHere
          open={fixing === 'klaviyo'}
          title="Sign-ups need your Klaviyo"
          reason={klaviyoItem.value}
          saved="Your popup is saved"
          options={[
            {
              key: 'connect',
              title: `${klaviyoItem.fix.label} Klaviyo`,
              detail: 'New emails land in a list there',
              ...klaviyoItem.fix
            }
          ]}
          onClose={() => setFixing(null)}
        />
      ) : null}
    </StudioDialog>
  )
}

function Card({
  tone,
  title,
  words,
  children
}: {
  tone?: 'bad' | 'warn'
  title: string
  words: string
  children: React.ReactNode
}) {
  return (
    <div className={styles.card} data-tone={tone}>
      <div>
        <strong>{title}</strong>
        <p>{words}</p>
      </div>
      <div className={styles.cardActions}>{children}</div>
    </div>
  )
}

/** The popup on a laptop and a phone, and who sees it. */
function StoreView({
  view,
  children
}: {
  view: ReadyView
  children: React.ReactNode
}) {
  return (
    <section className={styles.store} aria-label="Your popup on your store">
      <div className={styles.browser}>
        <div className={styles.browserBar} aria-hidden="true">
          <i />
          <i />
          <span>{view.host ?? 'your store'}</span>
        </div>
        <div className={styles.screenBox} style={{ height: 296 }}>
          <StorePage />
          <PreviewThumb
            document={view.document}
            title={`${view.popup.name} on a laptop`}
            height={296}
            viewportWidth={1040}
            className={styles.onStore}
          />
          <SeeSteps
            className={styles.seeSteps}
            name={view.popup.name}
            store={view.host ?? undefined}
            document={view.document}
            code={view.code}
          />
        </div>
      </div>
      <div className={styles.phoneRow}>
        <div className={styles.phone}>
          <div className={styles.screenBox} style={{ width: 140, height: 240 }}>
            <StorePage />
            <PreviewThumb
              document={view.document}
              title={`${view.popup.name} on a phone`}
              height={240}
              viewportWidth={375}
              className={styles.onStore}
            />
          </div>
        </div>
        {children}
      </div>
    </section>
  )
}

/** The request the owner pastes into his own Claude, copied. */
async function copyForClaude() {
  const line = await readyLine()
  if (!line.forClaude)
    return { error: line.error ?? 'The line could not be made. Try again' }
  try {
    await navigator.clipboard.writeText(line.forClaude)
  } catch {
    return { error: 'Your browser did not let GROS copy it' }
  }
  return { message: 'Copied. Paste it to your Claude' }
}

/** Copies text; says so, or says to copy it by hand. */
function CopyButton({
  text,
  label,
  copied = 'Copied',
  className
}: {
  text: string
  label: string
  copied?: string
  className?: string
}) {
  const [done, setDone] = useState<'copied' | 'failed' | null>(null)
  return (
    <button
      type="button"
      className={className}
      disabled={!text}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setDone('copied')
        } catch {
          setDone('failed')
        }
      }}
    >
      <span role="status">
        {done === 'copied'
          ? copied
          : done === 'failed'
            ? 'Select and copy it'
            : label}
      </span>
    </button>
  )
}

/** How often GROS asks whether the store has loaded the line. */
export const installPollMs = 5000

/** "One line in your store": only when the store does not have it yet. */
function LineScreen({
  live,
  popupId,
  onChecked,
  onSkip
}: {
  live: boolean
  popupId: string
  onChecked: () => void
  onSkip: () => void
}) {
  const router = useRouter()
  const [line, setLine] = useState<LineAnswer>({})
  const [checking, start] = useTransition()
  const [missing, setMissing] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    readyLine()
      .catch(() => ({ error: 'The line could not be made. Try again.' }))
      .then((r) => active && setLine(r))
    return () => {
      active = false
    }
  }, [])
  const found = useCallback(() => {
    router.refresh()
    onChecked()
  }, [router, onChecked])
  // A live popup tells GROS by itself the first time the store loads it.
  useEffect(() => {
    if (!live) return
    let active = true
    const timer = window.setInterval(async () => {
      const result = await checkInstall(popupId).catch(() => null)
      if (!active || !result?.seen) return
      window.clearInterval(timer)
      found()
    }, installPollMs)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [live, popupId, found])
  const check = () =>
    start(async () => {
      setMissing(null)
      const [pages, seen] = await Promise.all([
        checkStorePages().catch(() => null),
        checkInstall(popupId).catch(() => null)
      ])
      if (pages?.line === 'found' || seen?.seen) found()
      else
        setMissing(
          pages?.line === 'missing'
            ? 'GROS opened your store and the line is not there yet. Save the theme, then check again.'
            : 'GROS could not open your store to look. If you saved the line, carry on.'
        )
    })
  return (
    <StudioDialog
      title="One line in your store"
      step={3}
      closeHref={live ? '/popups' : `/popups/${popupId}`}
      foot={
        <>
          <div>
            <strong>You do this once.</strong>
            <span>
              {live ? 'Your popup is on and waits for this line.' : ''}
            </span>
          </div>
          <div className={styles.footActions}>
            <CopyButton
              text={line.forClaude ?? ''}
              label="Ask your Claude to do it"
              copied="Copied. Paste it to your Claude"
              className={styles.grey}
            />
            <button
              type="button"
              className={styles.dark}
              disabled={checking}
              aria-busy={checking}
              onClick={check}
            >
              Check my store
            </button>
          </div>
        </>
      }
    >
      <div className={styles.install}>
        <div className={styles.codeRow}>
          <code>{line.snippet ?? (line.error ? '' : 'Making your line…')}</code>
          <CopyButton
            text={line.snippet ?? ''}
            label="Copy"
            className={styles.pill}
          />
        </div>
        <ol>
          {(line.steps ?? []).map((s, i) => (
            <li key={s}>
              <span aria-hidden="true">{i + 1}</span>
              <span>{s}</span>
            </li>
          ))}
        </ol>
      </div>
      <Answer error={line.error} />
      {missing ? (
        <Card tone="warn" title="Not found yet" words={missing}>
          <button type="button" className={styles.pill} onClick={onSkip}>
            Carry on
          </button>
        </Card>
      ) : null}
    </StudioDialog>
  )
}

/** "Your popup is on your store", and what happens from now on. */
function LiveScreen({
  view,
  warning,
  seen,
  onLine
}: {
  view: ReadyView
  warning?: string
  seen: boolean
  onLine: () => void
}) {
  const welcome = view.items.find((i) => i.id === 'welcome')
  return (
    <StudioDialog
      title="Live"
      step={3}
      foot={
        <>
          <span />
          <div className={styles.footActions}>
            {seen && view.host ? (
              <a
                href={`https://${view.host}`}
                target="_blank"
                rel="noreferrer"
                className={styles.grey}
              >
                See it on my store
              </a>
            ) : null}
            <Link
              href={'/popups' as Route}
              scroll={false}
              className={styles.dark}
            >
              Done
            </Link>
          </div>
        </>
      }
    >
      <div className={styles.live}>
        <span className={styles.bigTick} aria-hidden="true">
          <Check size={32} strokeWidth={2.6} />
        </span>
        <h2>{seen ? 'Your popup is on your store' : 'Your popup is on'}</h2>
        <p>
          {view.listName
            ? `New emails land in ${view.listName} in your Klaviyo.`
            : 'New emails land in your Klaviyo.'}
        </p>
        {warning ? (
          <Card tone="warn" title="One thing left in Klaviyo" words={warning}>
            {null}
          </Card>
        ) : null}
        {!seen ? (
          <Card
            tone="warn"
            title="Waiting for your store"
            words="It shows as soon as the GROS line is in your theme."
          >
            <button type="button" className={styles.pillDark} onClick={onLine}>
              Show me the line
            </button>
          </Card>
        ) : null}
        <ul className={styles.liveCards}>
          <li>
            <Mail size={22} aria-hidden="true" />
            <div>
              <strong>Your code</strong>
              <p>
                {!welcome
                  ? 'This popup gives no code.'
                  : view.code
                    ? 'The popup shows it on screen.'
                    : 'Your welcome email sends it.'}
              </p>
            </div>
          </li>
          <li>
            <Sparkles size={22} aria-hidden="true" />
            <div>
              <strong>GROS keeps testing</strong>
              <p>Headline, photo, button and timing. Never your discount.</p>
            </div>
          </li>
          <li>
            <Bell size={22} aria-hidden="true" />
            <div>
              <strong>You hear from us</strong>
              <p>Only if something breaks.</p>
            </div>
          </li>
        </ul>
      </div>
    </StudioDialog>
  )
}
