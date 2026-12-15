import { SitePage } from '@/components/site/site-chrome'

/**
 * The public Privacy and Terms pages (PRIVACY-PUBLISH), in the website's
 * look (SITE-002): the top bar, the policy on one white card, the footer.
 */
export default function AuthLayout({
  children
}: {
  children: React.ReactNode
}) {
  return (
    <SitePage>
      <main className="mx-auto w-full max-w-[820px] flex-1 px-[var(--space-4)] pt-[var(--space-10)]">
        <div className="rounded-[var(--radius-xl)] bg-[var(--white)] p-[var(--space-10)] max-sm:p-[var(--space-6)]">
          {children}
        </div>
      </main>
    </SitePage>
  )
}
