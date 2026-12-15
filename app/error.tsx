'use client'

import { useEffect } from 'react'
import { Button } from '@/components/gros/button'
import { ErrorState } from '@/components/gros/states'
import { SitePage } from '@/components/site/site-chrome'

/**
 * The app's last error page (UI-AUTH), for a page with no error state of
 * its own: the GROS error card, in the website's look (SITE-002). What
 * happened, that what was saved is safe, and Try again, which reads the
 * page again and never repeats a save.
 */
export default function ErrorPage({
  error,
  retry
}: {
  error: Error & { digest?: string }
  retry: () => void
}) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <SitePage plain>
      <main className="mx-auto flex w-full max-w-[640px] flex-1 flex-col justify-center px-[var(--space-4)] py-[var(--space-12)]">
        <ErrorState
          title="Page did not open"
          reason="We could not open this page just now. What you saved is safe."
          action={<Button label="Try again" onClick={retry} />}
        />
        {error.digest ? (
          <p className="type-caption mt-[var(--space-3)] px-[var(--space-8)] text-[var(--stone)]">
            Reference: {error.digest}
          </p>
        ) : null}
      </main>
    </SitePage>
  )
}
