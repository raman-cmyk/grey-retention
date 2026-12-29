import type { Route } from 'next'
import { Check, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import styles from './studio.module.css'

/**
 * POP-UX-201: the white dialog every popup screen sits in: a title, the
 * three steps (Pick a popup, Check, Go live) while a popup is being made,
 * the content, and one footer with the next step.
 */
const steps = ['Pick a popup', 'Check', 'Go live'] as const

export function StepBar({ step }: { step: 1 | 2 | 3 }) {
  return (
    <ol aria-label={`Step ${step} of 3`} className={styles.steps}>
      {steps.map((label, i) => {
        const n = i + 1
        const state = n < step ? 'done' : n === step ? 'now' : 'next'
        return (
          <li key={label}>
            {i > 0 ? (
              <span
                aria-hidden="true"
                className={styles.stepLine}
                data-done={n <= step}
              />
            ) : null}
            <span
              className={styles.step}
              data-state={state}
              aria-current={state === 'now' ? 'step' : undefined}
            >
              <span className={styles.stepMark} aria-hidden="true">
                {state === 'done' ? <Check size={13} strokeWidth={3} /> : n}
              </span>
              {label}
              {state === 'done' ? (
                <span className="sr-only"> (done)</span>
              ) : null}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

export function StudioDialog({
  title,
  step,
  size = 'small',
  tools,
  closeHref = '/popups',
  foot,
  children
}: {
  title: ReactNode
  step?: 1 | 2 | 3
  size?: 'small' | 'medium' | 'large' | 'studio'
  /** Extra round buttons beside Close. */
  tools?: ReactNode
  closeHref?: string
  foot?: ReactNode
  children: ReactNode
}) {
  return (
    <div className={styles.dialog} data-size={size}>
      <div className={styles.dialogTop}>
        <div className={styles.dialogTitle}>
          {typeof title === 'string' ? <h1>{title}</h1> : title}
        </div>
        <div className={styles.dialogTools}>
          {tools}
          <Link
            href={closeHref as Route}
            scroll={false}
            aria-label="Close"
            className={styles.round}
          >
            <X size={18} aria-hidden="true" />
          </Link>
        </div>
      </div>
      {step ? <StepBar step={step} /> : null}
      {children}
      {foot ? <div className={styles.foot}>{foot}</div> : null}
    </div>
  )
}
