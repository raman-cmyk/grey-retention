'use client'

import { useActionState } from 'react'
import { Button } from '@/components/gros/button'
import { Field } from '@/components/gros/input'
import { initialAuthActionState } from '@/features/auth/domain/types'
import { resendConfirmation } from '@/features/auth/presentation/actions'
import { AuthFeedback } from './auth-feedback'

/**
 * "Send the email again" (AUD-FIX-002, BAS-001): shown after sign-up, for a
 * confirmation email that did not arrive. The address is filled in from
 * the sign-up form and can be corrected.
 */
export function ResendConfirmationForm({ email }: { email?: string }) {
  const [state, action, pending] = useActionState(
    resendConfirmation,
    initialAuthActionState
  )
  return (
    <form
      action={action}
      aria-busy={pending}
      aria-label="Send the confirmation email again"
      className="flex w-full flex-col items-start gap-[var(--space-4)]"
    >
      <Field
        label="Email for the confirmation"
        name="email"
        type="email"
        autoComplete="email"
        defaultValue={email}
        required
        error={state.fieldErrors?.email?.[0]}
      />
      <Button
        type="submit"
        label="Send the email again"
        kind="quiet"
        disabled={pending}
      />
      <AuthFeedback state={state} />
    </form>
  )
}
