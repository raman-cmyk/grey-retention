'use client'

import { usePressed } from '@/components/ui/use-pressed'
import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import {
  goLivePopup,
  makeWelcomeEmail,
  setBrandPopupStatus,
  setPopupAudience,
  turnOnWelcomeEmail,
  type ActionAnswer,
  type GoLiveAnswer
} from './actions'
import type { Audience } from './audience'
import { Answer } from './controls'
import { editorLink } from './editor-link'
import { FitCheck, type FitResult } from './fit-check'
import { canGoLive } from './ready'
import { checkRows, fittedItems, lineState } from './ready-rows'
import { ReadyFrame, Row } from './ready-frame'
import type { ReadyView } from './ready-model'
import styles from './ready.module.css'
import {
  checkKlaviyoPopups,
  checkStorePages,
  type KlaviyoPopupsAnswer,
  type StorePagesAnswer
} from './store-check-actions'
import { WhoSees } from './who-sees'

/**
 * The check before going live: what needs a fix first, each with its one
 * button, then what is fine. Go live waits for every fix.
 */
export function ReadyCheck({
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
  const [refreshing, startRefresh] = useTransition()
  const refresh = () => startRefresh(() => router.refresh())
  const [answer, setAnswer] = useState<GoLiveAnswer>({})
  const [store, setStore] = useState<StorePagesAnswer | null>(null)
  const [klaviyo, setKlaviyo] = useState<KlaviyoPopupsAnswer | null>(null)
  // What the owner decided about each other popup.
  const [turnOff, setTurnOff] = useState<string[]>([])
  const [keep, setKeep] = useState<string[]>([])
  // GROS could not make a sign-up list: the owner picks one of his own.
  const [pickList, setPickList] = useState<{ id: string; name: string }[]>([])
  const [listId, setListId] = useState('')
  const [run, setRun] = useState(0)
  // Measured again for every run and every new version of the popup.
  const measured = `${run}:${view.popup.revision}:${view.document.length}`
  const [fitted, setFitted] = useState<{ key: string; fit: FitResult }>({
    key: measured,
    fit: 'checking'
  })
  const fit = fitted.key === measured ? fitted.fit : 'checking'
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
  const archived = view.popup.status === 'archived'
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
    refresh()
  }

  const items = fittedItems(view, fit)
  const welcome = items.find((i) => i.id === 'welcome')
  const fixes = items.filter((i) => i.state === 'fix')
  const line = lineState(view, store, skipLine)
  const openForms = (klaviyo?.forms ?? []).filter(
    (f) => !turnOff.includes(f.id) && !keep.includes(f.id)
  )
  const openTools = (store?.tools ?? []).filter((t) => !keep.includes(t))
  const others = [
    ...(klaviyo?.forms ?? []).map((f) => ({ ...f, tool: false })),
    ...(store?.tools ?? []).map((t) => ({ id: t, name: t, tool: true }))
  ]
  const undecided = openForms.length + openTools.length
  const looking = canEdit && (!store || !klaviyo)
  const rows = checkRows({ items, store, klaviyo, line, canEdit })
  const waiting = rows.filter((r) => r.state === 'busy').length
  const busy = looking || refreshing || fit === 'checking'
  const toFix =
    fixes.length + (undecided ? 1 : 0) + (line.state === 'bad' ? 1 : 0)
  const ready = canGoLive(items) && fit === 'ok' && !busy && !toFix

  // "Fix 2 to go live" does the first fix, or shows where it is.
  const list = useRef<HTMLUListElement>(null)
  const fixFirst = () => {
    const row = list.current?.querySelector('[data-state="bad"]')
    const ways = row?.querySelectorAll<HTMLElement>('a,button') ?? []
    row?.scrollIntoView?.({ block: 'nearest' })
    if (ways.length === 1) ways[0]!.click()
    else ways[0]?.focus()
  }
  const goLive = () =>
    start(async () => {
      setAnswer({})
      const result: GoLiveAnswer = await goLivePopup({
        id: view.popup.id,
        expected: revision,
        fit: 'ok',
        ...(replacing.length ? { replace: replacing.map((o) => o.id) } : {}),
        ...(turnOff.length ? { offForms: turnOff } : {}),
        ...(listId ? { listId } : {})
      }).catch(() => ({ error: 'GROS did not answer. Try again.' }))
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
      if (result.live) onLive(result, line.seen)
      // Live, or something changed since: the page is read again.
      router.refresh()
    })
  const act = (action: (id: string) => Promise<ActionAnswer>) =>
    start(async () => {
      const result = await action(view.popup.id).catch(() => ({
        error: 'GROS did not answer. Try again.'
      }))
      setAnswer(result)
      router.refresh()
    })

  return (
    <ReadyFrame
      title="Check before going live"
      view={view}
      under={
        <div className={styles.under}>
          <span aria-hidden="true">Who sees it</span>
          <WhoSees
            className={styles.who}
            rules={audience}
            disabled={!canEdit || archived || pending || saving}
            onChange={chooseAudience}
          />
        </div>
      }
      actions={
        <>
          <Link
            href={editorLink(view.popup.id)}
            scroll={false}
            className={styles.quiet}
          >
            {canEdit && !archived ? 'Back to editing' : 'Back'}
          </Link>
          {!canEdit ? (
            <strong className={styles.viewOnly}>View only</strong>
          ) : archived ? (
            <button
              type="button"
              className={styles.go}
              disabled={pending}
              {...working('restore')}
              onClick={() => act((id) => setBrandPopupStatus(id, 'restore'))}
            >
              Restore
            </button>
          ) : (
            <button
              type="button"
              className={styles.go}
              data-fix={!busy && toFix > 0}
              disabled={pending || saving || busy || (!toFix && !ready)}
              {...working('live')}
              onClick={toFix ? fixFirst : goLive}
            >
              {!busy && toFix
                ? `Fix ${toFix} to go live`
                : changed
                  ? 'Update live popup'
                  : 'Go live'}
            </button>
          )}
        </>
      }
    >
      <div className={styles.top}>
        <h2 aria-live="polite">
          {archived
            ? 'This popup is archived'
            : busy
              ? 'Checking your store'
              : toFix
                ? `${toFix} ${toFix === 1 ? 'thing' : 'things'} to fix`
                : changed
                  ? 'Ready to update'
                  : 'Ready to go live'}
        </h2>
        {busy ? (
          <span>
            {rows.length - waiting} of {rows.length}
          </span>
        ) : canEdit && !archived ? (
          <button
            type="button"
            className={styles.text}
            disabled={pending}
            onClick={checkAgain}
          >
            Check again
          </button>
        ) : null}
      </div>
      <div className={styles.said}>
        <Answer error={answer.error} message={answer.message} />
      </div>
      {view.offerTest ? <p className={styles.note}>{view.offerTest}</p> : null}
      {pickList.length && canEdit ? (
        <label className={styles.field}>
          Sign-ups go to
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
      <ul ref={list} className={styles.rows} aria-label="To fix">
        {fixes.map((i) => (
          <Row key={i.id} state="bad" title={i.label} detail={i.value}>
            {i.fix && canEdit ? (
              <Link href={i.fix.href} scroll={false} className={styles.fix}>
                {i.fix.label}
              </Link>
            ) : canEdit ? (
              <button type="button" className={styles.fix} onClick={checkAgain}>
                Try again
              </button>
            ) : null}
          </Row>
        ))}
        {canEdit && line.state === 'bad' ? (
          <Row state="bad" title={line.title} detail={line.detail}>
            <button type="button" className={styles.fix} onClick={onLine}>
              {line.fix}
            </button>
          </Row>
        ) : null}
        {others.length && canEdit && !looking ? (
          <OtherPopups
            others={others}
            undecided={undecided}
            turnOff={turnOff}
            keep={keep}
            disabled={pending}
            onTurnOff={setTurnOff}
            onKeep={setKeep}
          />
        ) : null}
        {canEdit && line.state === 'quiet' ? (
          <Row state="note" title={line.title} detail={line.detail}>
            <button type="button" className={styles.fix} onClick={onLine}>
              {line.fix}
            </button>
          </Row>
        ) : null}
        {welcome?.action === 'make_welcome' && canEdit ? (
          <Row
            state="note"
            title="No welcome email for this code"
            detail="The popup shows the code instead"
          >
            <button
              type="button"
              className={styles.fix}
              aria-label="Make the welcome email"
              disabled={pending}
              {...working('make')}
              onClick={() => act(makeWelcomeEmail)}
            >
              Make it
            </button>
          </Row>
        ) : null}
        {welcome?.action === 'turn_on_welcome' && canEdit ? (
          <Row
            state="note"
            title="Your welcome email is off"
            detail={
              view.isOwner
                ? 'Once on, it goes to everyone added to this list in Klaviyo'
                : 'The workspace owner turns it on'
            }
          >
            {view.isOwner ? (
              <button
                type="button"
                className={styles.fix}
                aria-label="Turn on the welcome email"
                disabled={pending}
                {...working('on')}
                onClick={() => act(turnOnWelcomeEmail)}
              >
                Turn on
              </button>
            ) : null}
          </Row>
        ) : null}
      </ul>
      <ul className={styles.rows} aria-label="What GROS checks">
        {rows.map((r) => (
          <Row key={r.name} state={r.state} title={r.name} detail={r.detail}>
            {r.name === 'GROS line' && r.state === 'note' && canEdit ? (
              <button type="button" className={styles.fix} onClick={onLine}>
                Show the line
              </button>
            ) : null}
          </Row>
        ))}
      </ul>
      <FitCheck
        key={measured}
        view={view}
        onResult={(result) => setFitted({ key: measured, fit: result })}
      />
    </ReadyFrame>
  )
}

/** Popups of other tools on the store: turn each off, or keep it. */
function OtherPopups({
  others,
  undecided,
  turnOff,
  keep,
  disabled,
  onTurnOff,
  onKeep
}: {
  others: { id: string; name: string; tool: boolean }[]
  undecided: number
  turnOff: string[]
  keep: string[]
  disabled: boolean
  onTurnOff: (ids: string[]) => void
  onKeep: (ids: string[]) => void
}) {
  const open = others.filter(
    (o) => !o.tool && !turnOff.includes(o.id) && !keep.includes(o.id)
  )
  return (
    <Row
      state={undecided ? 'bad' : 'ok'}
      title={
        others.length === 1
          ? 'Another popup is on'
          : `${others.length} other popups are on`
      }
      more={
        <ul className={styles.others} aria-label="Other popups">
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
                    className={styles.text}
                    aria-label={`Undo for ${o.name}`}
                    disabled={disabled}
                    onClick={() => {
                      onTurnOff(turnOff.filter((id) => id !== o.id))
                      onKeep(keep.filter((id) => id !== o.id))
                    }}
                  >
                    Undo
                  </button>
                ) : o.tool ? (
                  <button
                    type="button"
                    className={styles.text}
                    aria-label={`The ${o.name} popup is off`}
                    disabled={disabled}
                    onClick={() => onKeep([...keep, o.id])}
                  >
                    It is off
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className={styles.text}
                      aria-label={`Turn off ${o.name}`}
                      disabled={disabled}
                      onClick={() => onTurnOff([...turnOff, o.id])}
                    >
                      Turn off
                    </button>
                    <button
                      type="button"
                      className={styles.text}
                      aria-label={`Keep ${o.name} on`}
                      disabled={disabled}
                      onClick={() => onKeep([...keep, o.id])}
                    >
                      Keep
                    </button>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      }
    >
      {open.length > 1 ? (
        <button
          type="button"
          className={styles.fix}
          disabled={disabled}
          onClick={() => onTurnOff([...turnOff, ...open.map((f) => f.id)])}
        >
          Turn all off
        </button>
      ) : null}
    </Row>
  )
}
