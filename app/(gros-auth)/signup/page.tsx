import { AuthTitle } from '@/components/auth/auth-feedback'
import { SignupForm } from '@/components/auth/signup-form'
import {
  SiteAuthSplit,
  SiteLead,
  SiteSwitch
} from '@/components/site/site-auth'
import type { Metadata } from 'next'
import { z } from 'zod'

export const metadata: Metadata = { title: 'Create your account' }

/**
 * Create an account (UI-AUTH), in the website's look (SITE-002). A team
 * invite's link brings the invited address in `?email=` (TEAM-INVITE-001).
 */
export default async function SignupPage({
  searchParams
}: {
  searchParams: Promise<{ email?: string | string[] }>
}) {
  const asked = z
    .email()
    .max(254)
    .safeParse((await searchParams).email)
  const invited = asked.success ? asked.data : undefined
  return (
    <SiteAuthSplit>
      <AuthTitle text="Create account" highlightLast />
      <SiteLead>
        {invited
          ? 'Use this email address, then accept your invite'
          : 'Three fields. Then you connect Klaviyo'}
      </SiteLead>
      <SignupForm email={invited} />
      <SiteSwitch
        question="Already have an account?"
        // Invites wait on /onboarding, also for someone with a workspace.
        href={invited ? '/login?next=/onboarding' : '/login'}
        label="Log in"
      />
    </SiteAuthSplit>
  )
}
