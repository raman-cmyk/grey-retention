'use client'

import type { Route } from 'next'
import { useState } from 'react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import type { GoLiveAnswer } from './actions'
import { ReadyCheck } from './ready-check'
import { ReadyFrame, Row, SwapPictures } from './ready-frame'
import { ReadyLine } from './ready-line'
import type { ReadyView } from './ready-model'
import styles from './ready.module.css'
import { StudioDialog } from './studio-dialog'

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
  const isLive = !!done.live || (live && !changed)
  if (!agreed && screen === 'check')
    return (
      <SwapScreen
        view={view}
        names={replacing.map((o) => o.name).join(', ')}
        onAgree={() => setAgreed(true)}
      />
    )
  if (screen === 'line')
    return (
      <ReadyLine
        view={view}
        live={live || isLive}
        onBack={() => setScreen(isLive ? 'live' : 'check')}
        onChecked={() => {
          setDone((d) => ({ ...d, installed: true }))
          setScreen(isLive ? 'live' : 'check')
        }}
        onSkip={() => {
          setSkipLine(true)
          setScreen(isLive ? 'live' : 'check')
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
    <ReadyCheck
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

/** One popup at a time: the owner agrees to swap the live one. */
function SwapScreen({
  view,
  names,
  onAgree
}: {
  view: ReadyView
  names: string
  onAgree: () => void
}) {
  return (
    <StudioDialog
      size="editor"
      title="Swap your live popup?"
      tools={
        <>
          <Link
            href={'/popups' as Route}
            scroll={false}
            className={styles.quiet}
          >
            Keep the old one
          </Link>
          <button
            type="button"
            className={styles.go}
            disabled={!view.canEdit}
            onClick={onAgree}
          >
            Use the new one
          </button>
        </>
      }
    >
      <SwapPictures view={view} names={names} />
    </StudioDialog>
  )
}

/** "Your popup is on your store", and where the emails and the code go. */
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
  const offer = view.items.find((i) => i.id === 'offer')
  const byEmail = view.items.some((i) => i.id === 'welcome')
  return (
    <ReadyFrame
      title="It is live"
      view={view}
      actions={
        <>
          {seen && view.host ? (
            <a
              href={`https://${view.host}`}
              target="_blank"
              rel="noreferrer"
              className={styles.quiet}
            >
              See it on my store
            </a>
          ) : null}
          <Link href={'/popups' as Route} scroll={false} className={styles.go}>
            Done
          </Link>
        </>
      }
    >
      <div className={styles.top}>
        <h2>{seen ? 'Your popup is on your store' : 'Your popup is on'}</h2>
      </div>
      <ul className={styles.rows} aria-label="What happens now">
        {!seen ? (
          <Row
            state="bad"
            title="Waiting for your store"
            detail="It shows once the GROS line is in your theme"
          >
            <button type="button" className={styles.fix} onClick={onLine}>
              Show the line
            </button>
          </Row>
        ) : null}
        {warning ? (
          <Row
            state="note"
            title="One thing left in Klaviyo"
            detail={warning}
          />
        ) : null}
        <Row
          state="ok"
          title="New emails"
          detail={`Go to ${view.listName ?? 'your list'} in Klaviyo`}
        />
        <Row
          state="ok"
          title={offer?.value ?? 'Your offer'}
          detail={
            view.code
              ? 'Shown in the popup after they sign up'
              : byEmail
                ? 'Sent by your welcome email'
                : undefined
          }
        />
        <Row
          state="ok"
          title="GROS keeps testing"
          detail="Headline, photo, button and timing"
        />
      </ul>
    </ReadyFrame>
  )
}
