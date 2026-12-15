import { LoadingSignal } from '@/components/gros/loading-signal'
import { SitePage } from '@/components/site/site-chrome'

/**
 * A sign-in or account screen is opening (SITE-002): the website look with
 * the mark alone (admin and designer sign-in open here too), one quiet
 * line, busy. No `main`: while the page streams in, Next keeps it hidden
 * beside this fallback, and the page alone holds the one `main`.
 */
export default function AuthLoading() {
  return (
    <SitePage plain>
      <div className="flex flex-1 items-center justify-center p-[var(--space-8)]">
        <LoadingSignal words="Opening" compact />
      </div>
    </SitePage>
  )
}
