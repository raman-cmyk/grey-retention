import { SignInPanel } from '@/components/auth/sign-in-panel'
import { LegalLinks } from '@/components/auth/legal-links'
import { FocusShell } from '@/components/gros/steps'
import { safeNext } from '@/features/auth/domain/next'
import type { Metadata } from 'next'

export const metadata: Metadata = { title: 'Sign in' }

/** The callback could not sign the person in from an email link. */
const linkFailed =
  'That link expired or was opened on another device. Sign in, or ask for a new link with Reset password.'

/** Sign in to a store's workspace (UI-AUTH), on the GROS focused shell. */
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
    <FocusShell>
      <SignInPanel
        title="Welcome back"
        surface="client"
        next={safeNext('client', next)}
        notice={error === 'callback' ? linkFailed : null}
        signupHref="/signup"
      />
      <LegalLinks />
    </FocusShell>
  )
}
