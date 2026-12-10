import type { Route } from 'next'
import type { ReactNode } from 'react'
import type { SetupStepKey } from './flow-model'
import styles from './setup.module.css'

/** The parts every setup step uses (UI-ONBb). */
export const setupPath = (step?: SetupStepKey) =>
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
