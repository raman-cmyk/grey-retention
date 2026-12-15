import { AuthTitle } from '@/components/auth/auth-feedback'
import { ResetRequestForm } from '@/components/auth/reset-request-form'
import { SiteAuthCard, SiteLead, SiteSwitch } from '@/components/site/site-auth'
import type { Metadata } from 'next'

export const metadata: Metadata = { title: 'Forgot password' }

/**
 * Ask for a reset link (UI-AUTH), in the website's look (SITE-002); the
 * answer never says if the account exists.
 */
export default function ForgotPasswordPage() {
  return (
    <SiteAuthCard art="envelope-key">
      <AuthTitle text="Reset password" highlightLast />
      <SiteLead>We will email you a link to set a new one</SiteLead>
      <ResetRequestForm />
      <SiteSwitch
        question="Remembered it?"
        href="/login"
        label="Back to sign in"
      />
    </SiteAuthCard>
  )
}
