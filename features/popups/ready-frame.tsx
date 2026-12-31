'use client'

import { ArrowRight, Check } from 'lucide-react'
import {
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref
} from 'react'
import { bareDocument } from './bare-document'
import { devices } from './fit-check'
import { StorePage } from './preview-frame'
import type { ReadyView } from './ready-model'
import { frameSandbox } from './render'
import { StudioDialog } from './studio-dialog'
import styles from './ready.module.css'

/**
 * POP-EDIT-001: the window of the last step, the same one as the editor: the
 * next step in the title bar, the popup big on the left, one slim column on
 * the right. The check, the line and "It is live" only change the column.
 */
export function ReadyFrame({
  title,
  view,
  actions,
  under,
  closeHref,
  children
}: {
  title: string
  view: ReadyView
  actions: ReactNode
  /** Beside the pictures: who sees it. */
  under?: ReactNode
  closeHref?: string
  children: ReactNode
}) {
  return (
    <StudioDialog
      size="editor"
      title={title}
      tools={actions}
      {...(closeHref ? { closeHref } : {})}
    >
      <div className={styles.workspace}>
        <section className={styles.stage} aria-label="Your popup on your store">
          <div className={styles.laptop}>
            <div className={styles.bar} aria-hidden="true">
              {view.host ?? 'Your store'}
            </div>
            <Screen
              document={view.document}
              title={`${view.popup.name} on a laptop`}
              width={1120}
              height={700}
              store
            />
            {under}
          </div>
          <div className={styles.phone}>
            <Screen
              document={view.document}
              title={`${view.popup.name} on a phone`}
              width={devices.phone.w}
              height={devices.phone.h}
              store
            />
          </div>
        </section>
        <aside className={styles.side}>{children}</aside>
      </div>
    </StudioDialog>
  )
}

/** The popup that turns off and the one that takes its place. */
export function SwapPictures({
  view,
  names
}: {
  view: ReadyView
  names: string
}) {
  return (
    <div className={styles.swap}>
      <section className={styles.swapOne} data-off="true">
        <h2>
          {names}
          <span>Turns off</span>
        </h2>
        {view.otherDocument ? (
          <Screen
            document={bareDocument(view.otherDocument)}
            title={`${names} preview`}
            width={820}
            height={600}
          />
        ) : null}
      </section>
      <ArrowRight size={22} aria-hidden="true" />
      <section className={styles.swapOne}>
        <h2>
          {view.popup.name}
          <span>Goes live</span>
        </h2>
        <Screen
          document={bareDocument(view.document)}
          title={`${view.popup.name} preview`}
          width={820}
          height={600}
        />
      </section>
    </div>
  )
}

/** The real popup at a real screen size, drawn smaller to fit its box. */
function Screen({
  document,
  title,
  width,
  height,
  store = false
}: {
  document: string
  title: string
  width: number
  height: number
  /** A plain store page behind it. */
  store?: boolean
}) {
  const box = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setScale(el.clientWidth / width)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [width])
  return (
    <div
      ref={box}
      className={styles.screen}
      data-store={store}
      style={{ aspectRatio: `${width} / ${height}` }}
      aria-hidden="true"
    >
      {store ? <StorePage /> : null}
      <iframe
        title={title}
        tabIndex={-1}
        sandbox={frameSandbox}
        referrerPolicy="no-referrer"
        srcDoc={document}
        style={{ width, height, transform: `scale(${scale})` }}
      />
    </div>
  )
}

export type RowState = 'ok' | 'bad' | 'note' | 'busy'
const spoken: Record<RowState, string> = {
  ok: ' (done)',
  bad: ' (needs you)',
  note: '',
  busy: ' (checking)'
}

/** One line of the column: a mark, what it is, and at most one way on. */
export function Row({
  state,
  title,
  detail,
  children,
  more,
  rowRef
}: {
  state: RowState
  title: string
  detail?: string
  /** The one button. */
  children?: ReactNode
  /** Under the line: the popups to choose about. */
  more?: ReactNode
  rowRef?: Ref<HTMLLIElement>
}) {
  return (
    <li ref={rowRef} className={styles.row} data-state={state}>
      <span className={styles.mark} aria-hidden="true">
        {state === 'ok' ? (
          <Check size={16} strokeWidth={2.6} />
        ) : state === 'busy' ? (
          <i />
        ) : (
          '!'
        )}
      </span>
      <div className={styles.words}>
        <strong>
          {title}
          {spoken[state] ? (
            <span className="sr-only">{spoken[state]}</span>
          ) : null}
        </strong>
        {detail ? <p>{detail}</p> : null}
      </div>
      {children}
      {more}
    </li>
  )
}
