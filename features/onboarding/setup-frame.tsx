import { Check } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { grosRoot } from '@/components/gros/font'
import { Mark } from '@/components/gros/mark'
import type { Step } from '@/components/gros/steps'
import styles from './setup.module.css'

/** A light setup frame. Only saved or waiting steps can be reopened. */
export function SetupFrame({
  children,
  steps,
  current = 0,
  shown = current,
  domain,
  wide = false,
  pending = false
}: {
  children: ReactNode
  steps?: readonly Step[]
  current?: number
  shown?: number
  domain?: string | null
  /** A step with cards side by side (Offers) takes more room. */
  wide?: boolean
  /** Loading fallbacks sit beside the page, which supplies the one main landmark. */
  pending?: boolean
}) {
  const Content = pending ? 'div' : 'main'
  return (
    <div className={grosRoot(styles.frame)}>
      <aside aria-label="Where you are" className={styles.rail}>
        <div className={styles.identity}>
          <Mark size={36} decorative />
          <span>GROS</span>
        </div>
        <div className={styles.journey}>
          <p className={styles.welcome}>Make it yours</p>
          {steps ? (
            <ol
              aria-label="Steps"
              data-count={steps.length}
              className={styles.steps}
            >
              {steps.map((step, index) => {
                const state =
                  index === current
                    ? 'now'
                    : step.waiting
                      ? 'waiting'
                      : (step.done ?? index < current)
                        ? 'done'
                        : 'todo'
                const body = (
                  <>
                    <span aria-hidden className={styles.stepMark}>
                      {state === 'done' ? <Check size={15} /> : index + 1}
                    </span>
                    <span className={styles.stepWords}>
                      <span>{step.name}</span>
                      {state === 'waiting' ? (
                        <span className={styles.waiting}>{step.waiting}</span>
                      ) : state !== 'now' || index !== shown ? (
                        <span className="sr-only">
                          {state === 'done'
                            ? ', done'
                            : state === 'now'
                              ? ', now'
                              : ', to do'}
                        </span>
                      ) : null}
                    </span>
                  </>
                )
                return (
                  <li
                    key={step.name}
                    aria-current={index === shown ? 'step' : undefined}
                    data-state={state}
                  >
                    {(state === 'done' || state === 'waiting') && step.href ? (
                      <Link className={styles.step} href={step.href}>
                        {body}
                      </Link>
                    ) : (
                      <div className={styles.step}>{body}</div>
                    )}
                  </li>
                )
              })}
            </ol>
          ) : null}
        </div>
        {domain ? <p className={styles.domain}>{domain}</p> : null}
      </aside>
      <Content className={styles.main}>
        <div
          className={pending ? styles.loading : styles.content}
          data-wide={wide || undefined}
        >
          {children}
        </div>
      </Content>
    </div>
  )
}
