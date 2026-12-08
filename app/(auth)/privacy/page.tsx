import type { Metadata } from 'next'
import { legalDraftsOn, privacyDraft } from '@/features/legal/drafts'
import { privacyPolicy } from '@/features/legal/published'
import { PolicyPage } from '@/features/legal/policy-page'

// PRIVACY-001: the short published policy is public. With LEGAL_DRAFTS=on
// the full draft (POLICY-DRAFT) shows instead, for review.
export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Privacy Policy' }

export default function Page() {
  return <PolicyPage draft={legalDraftsOn() ? privacyDraft : privacyPolicy} />
}
