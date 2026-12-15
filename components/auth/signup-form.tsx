'use client'

import { useActionState, useState } from 'react'
import { Button } from '@/components/gros/button'
import { Field } from '@/components/gros/input'
import { initialAuthActionState } from '@/features/auth/domain/types'
import { signUp } from '@/features/auth/presentation/actions'
import { PASSWORD_MIN } from '@/features/profile/rules'
import { AuthFeedback } from './auth-feedback'
import { ResendConfirmationForm } from './resend-confirmation-form'

/** Create an account (UI-AUTH): name, work email, password, one button. */
export function SignupForm() {
  const [state, action, pending] = useActionState(
    signUp,
    initialAuthActionState
  )
  const [email, setEmail] = useState('')
  // After sign-up: what to do next, and a way to get the email again.
  if (state.status === 'success')
    return (
      <div className="flex w-full flex-col items-start gap-[var(--space-5)]">
        <AuthFeedback state={state} />
        <ResendConfirmationForm email={email} />
      </div>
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
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={state.fieldErrors?.email?.[0]}
        />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={PASSWORD_MIN}
          required
          error={state.fieldErrors?.password?.[0]}
        />
      </div>
      <Button
        type="submit"
        label="Create account"
        size="focus"
        disabled={pending}
      />
      <AuthFeedback state={state} />
    </form>
  )
}
