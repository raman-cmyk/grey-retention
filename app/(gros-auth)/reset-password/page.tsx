import { AuthTitle } from '@/components/auth/auth-feedback'
import { PasswordUpdateForm } from '@/components/auth/password-update-form'
import { SiteAuthCard, SiteLead } from '@/components/site/site-auth'
import type { Metadata } from 'next'

export const metadata: Metadata = { title: 'Set a new password' }

/** Set a new password from a reset link (UI-AUTH), in the website's look (SITE-002). */
export default function ResetPasswordPage() {
  return (
    <SiteAuthCard art="envelope-key">
      <AuthTitle text="Set new password" highlightLast />
      <SiteLead>Pick one you have not used here before</SiteLead>
      <PasswordUpdateForm />
    </SiteAuthCard>
  )
}
