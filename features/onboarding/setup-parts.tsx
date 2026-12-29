import type { Route } from 'next'
import type { ReactNode } from 'react'
import { Check, CircleAlert, Clock } from 'lucide-react'
import type { SetupPlace } from './flow-model'
import styles from './setup.module.css'

/** The parts every setup step uses (UI-ONBb). */
export const setupPath = (step?: SetupPlace) =>
  (step ? `/setup?step=${step}` : '/setup') as Route

/**
 * The step's one `h1`, focusable by script only: `StepFocus` moves the
 * focus to it when the step changes.
 */
export function Title({ text }: { text: string }) {
  return (
    <h1 tabIndex={-1} className={styles.title}>
      {text}
    </h1>
  )
}

/** What staff see instead of a step's buttons. */
export function OwnerOnly() {
  return (
    <p className="type-body text-[var(--stone)]">
      Only the workspace owner can change this.
    </p>
  )
}

/** Small mist boxes inside the white shell, a label over each value. */
export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className={styles.facts}>
      {items.map(([label, value]) => (
        <div key={label} className={styles.fact}>
          <dt className="type-label text-[var(--stone)]">{label}</dt>
          <dd className="type-body-strong">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** A mist card with its name, and what goes at the right of the name. */
export function Panel({
  id,
  title,
  note,
  end,
  children
}: {
  id: string
  title: string
  note?: ReactNode
  end?: ReactNode
  children?: ReactNode
}) {
  return (
    <section className={styles.card} aria-labelledby={`setup-${id}`}>
      <div className={styles.panelHead}>
        <div>
          <h2 id={`setup-${id}`}>{title}</h2>
          {note ? <p className={styles.note}>{note}</p> : null}
        </div>
        {end}
      </div>
      {children}
    </section>
  )
}

export type PanelState = 'ok' | 'wait' | 'needs' | 'none'

/** Where one thing stands, in words, never by its mark alone. */
export function StateWords({
  state,
  words
}: {
  state: PanelState
  words: string
}) {
  const Icon = { ok: Check, wait: Clock, needs: CircleAlert, none: null }[state]
  return (
    <span className={styles.state} data-state={state}>
      {Icon ? <Icon size={16} aria-hidden="true" /> : null}
      {words}
    </span>
  )
}

/** The end of a page: a quiet note at the left, the main button at the right. */
export function PageEnd({
  note,
  children
}: {
  note?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className={styles.end}>
      <div className={styles.note}>{note}</div>
      <div className={styles.endButtons}>{children}</div>
    </div>
  )
}

/** Something that could not be read just now; never shown as "none". */
export function NotRead({ what }: { what: string }) {
  return (
    <p className="type-body text-[var(--stone)]">
      {what} could not be read just now. Open this page again in a minute.
    </p>
  )
}
