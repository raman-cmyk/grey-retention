'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { SiteArt } from './site-chrome'

/**
 * What a form says once its email is on the way (sign up, reset link),
 * in place of the form (SITE-002): the envelope, a short title and the
 * server's own words. The pressed button is gone, so focus moves to the
 * title, which a screen reader then reads with the words under it.
 */
export function SentNotice({
  title,
  message,
  children
}: {
  title: string
  message: string
  /** What to do when nothing arrives (send it again). */
  children?: ReactNode
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [])
  return (
    <div className="flex w-full flex-col items-center gap-[var(--space-4)] rounded-[var(--radius-lg)] bg-[var(--lime-soft)] px-[var(--space-6)] py-[var(--space-8)] text-center">
      <SiteArt name="envelope" className="h-[96px] w-[96px]" />
      <h2
        ref={heading}
        tabIndex={-1}
        className="type-heading text-[var(--forest)] outline-none"
      >
        {title}
      </h2>
      <p role="status" className="type-body text-[var(--ink)]">
        {message}
      </p>
      <p className="type-caption text-[var(--stone)]">
        Nothing there in a few minutes? Check spam or promotions
      </p>
      {children}
    </div>
  )
}
