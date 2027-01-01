'use client'

import { useActionState } from 'react'
import { Button } from '@/components/gros/button'
import { Field } from '@/components/gros/input'
import { initialAuthActionState } from '@/features/auth/domain/types'
import { signUp } from '@/features/auth/presentation/actions'
import { SentNotice } from '@/components/site/sent-notice'
import { AuthFeedback } from './auth-feedback'
import { ResendEmail } from './resend-email'

/** Create an account (UI-AUTH): name, work email, password, one button.
 * An invite link fills in the address (TEAM-INVITE-001). */
export function SignupForm({ email }: { email?: string }) {
  const [state, action, pending] = useActionState(
    signUp,
    initialAuthActionState
  )
  // SITE-002: once the email is on its way, say so in place of the form.
  if (state.status === 'success' && state.message)
    return (
      <SentNotice title="Check your email" message={state.message}>
        <ResendEmail email={state.unconfirmed} shown />
      </SentNotice>
    )
  return (
    <form
      action={action}
      aria-busy={pending}
      className="flex w-full flex-col items-start gap-[var(--space-5)]"
    >
      <div className="flex w-full flex-col gap-[var(--space-4)]">
        <Field
          label="Name"
          name="name"
          autoComplete="name"
          required
          error={state.fieldErrors?.name?.[0]}
        />
        <Field
          label="Work email"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={email}
          required
          error={state.fieldErrors?.email?.[0]}
        />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
          error={state.fieldErrors?.password?.[0]}
        />
      </div>
      <Button
        type="submit"
        label="Create account"
        size="focus"
        disabled={pending}
        aria-busy={pending}
      />
      <AuthFeedback state={state} />
    </form>
  )
}
