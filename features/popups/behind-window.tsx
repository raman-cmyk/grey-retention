'use client'

import { catchError, type ErrorInfo } from 'next/error'
import { useSelectedLayoutSegment } from 'next/navigation'
import type { ReactNode } from 'react'
import { PopupsNotRead } from './not-read'
import styles from './studio.module.css'

/** POP-BACK-001: the Popups page; out of reach while a window is open on it. */
export function BehindWindow({ children }: { children: ReactNode }) {
  const open = useSelectedLayoutSegment() !== null
  return (
    <div className={styles.behind} inert={open} aria-hidden={open || undefined}>
      {children}
    </div>
  )
}

/** A page that cannot be read says so and never takes the window with it. */
export const ListBoundary = catchError(
  (_: { children?: ReactNode }, { retry }: ErrorInfo) => (
    <PopupsNotRead retry={retry} />
  )
)
