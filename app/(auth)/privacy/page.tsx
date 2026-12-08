import type { Metadata } from 'next'
import { privacyPolicy } from '@/features/legal/privacy'
import { PolicyPage } from '@/features/legal/policy-page'

// PRIVACY-PUBLISH: the published Privacy Policy, public and without sign-in
// (Meta's App Review and Facebook Login link to it).
export const metadata: Metadata = {
  title: 'Privacy Policy'
}

export default function Page() {
  return <PolicyPage draft={privacyPolicy} />
}
