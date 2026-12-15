import { SignInPanel } from '@/components/auth/sign-in-panel'
import { SiteAuthCard, SiteLead, SiteSwitch } from '@/components/site/site-auth'
import { safeNext } from '@/features/auth/domain/next'
import type { Metadata } from 'next'

export const metadata: Metadata = { title: 'Sign in' }

/** Sign in to a store's workspace (UI-AUTH), in the website's look (SITE-002). */
export default async function ClientLoginPage({
  searchParams
}: {
  searchParams: Promise<{ next?: string | string[] }>
}) {
  const { next } = await searchParams
  return (
    <SiteAuthCard current="/login">
      <SignInPanel
        title="Welcome back"
        highlightLast
        lead={<SiteLead>Log in to see what the crew drafted</SiteLead>}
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
