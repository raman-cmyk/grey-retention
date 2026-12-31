import type { Route } from 'next'
import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import styles from './studio.module.css'

/**
 * POP-UX-201: the white window every popup screen sits in: a title bar with
 * Close, the content, and (in the pick window) one footer with the next step.
 * POP-EDIT-001: the editor and the check put the next step in the title bar.
 */
export function StudioDialog({
  title,
  size = 'small',
  tools,
  closeHref = '/popups',
  foot,
  children
}: {
  title: ReactNode
  /** No longer drawn: the window says where he is without a step bar. */
  step?: 1 | 2 | 3
  size?: 'small' | 'medium' | 'large' | 'editor'
  /** The next step and extra buttons, beside Close. */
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
      {children}
      {foot ? <div className={styles.foot}>{foot}</div> : null}
    </div>
  )
}
