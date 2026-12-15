import { AuthTitle } from '@/components/auth/auth-feedback'
import { SignupForm } from '@/components/auth/signup-form'
import {
  SiteAuthSplit,
  SiteLead,
  SiteSwitch
} from '@/components/site/site-auth'
import type { Metadata } from 'next'

export const metadata: Metadata = { title: 'Create your account' }

/** Create an account (UI-AUTH), in the website's look (SITE-002). */
export default function SignupPage() {
  return (
    <SiteAuthSplit>
      <AuthTitle text="Create account" highlightLast />
      <SiteLead>Three fields. Then you connect Klaviyo</SiteLead>
      <SignupForm />
      <SiteSwitch
        question="Already have an account?"
        href="/login"
        label="Log in"
      />
    </SiteAuthSplit>
  )
}
