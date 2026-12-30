import { SignInPanel } from '@/components/auth/sign-in-panel'
import { SiteAuthCard, SiteLead, SiteSwitch } from '@/components/site/site-auth'
import { safeNext } from '@/features/auth/domain/next'
import type { Metadata } from 'next'

export const metadata: Metadata = { title: 'Sign in' }

/** Sign in to a store's workspace (UI-AUTH), in the website's look (SITE-002). */
export default async function ClientLoginPage({
  searchParams
}: {
  searchParams: Promise<{
    next?: string | string[]
    error?: string | string[]
  }>
}) {
  const { next, error } = await searchParams
  return (
    <SiteAuthCard current="/login">
      <SignInPanel
        title="Welcome back"
        highlightLast
        lead={
          <SiteLead>
            {/* An email link opened in another browser cannot sign in, but
                the address is confirmed all the same (/auth/callback). */}
            {error === 'callback'
              ? 'Log in to go on. Resetting your password? Ask for a new link and open it in this browser'
              : 'Log in to see what the crew drafted'}
          </SiteLead>
        }
        after={
          <SiteSwitch
            question="New to GROS?"
            href="/signup"
            label="Create an account"
          />
        }
        surface="client"
        next={safeNext('client', next)}
      />
    </SiteAuthCard>
  )
}
