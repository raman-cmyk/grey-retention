'use client'

import { useActionState } from 'react'
import { Button } from '@/components/gros/button'
import { initialAuthActionState } from '@/features/auth/domain/types'
import { resendConfirmation } from '@/features/auth/presentation/actions'
import { AuthFeedback } from './auth-feedback'

/**
 * Sends the confirm email again (ONB-CLIENT-001): under "Check your email"
 * after sign up, and under a sign in that is refused because the address is
 * not confirmed yet. `shown` also says which address it goes to, so a typo
 * is seen.
 */
export function ResendEmail({
  email,
  shown = false
}: {
  email?: string
  shown?: boolean
}) {
  const [state, action, pending] = useActionState(
    resendConfirmation,
    initialAuthActionState
  )
  if (!email) return null
  return (
    <form
      action={action}
      aria-busy={pending}
      className={
        shown
          ? 'flex w-full flex-col items-center gap-[var(--space-3)]'
          : 'flex w-full flex-col items-start gap-[var(--space-3)]'
      }
    >
      <input type="hidden" name="email" value={email} />
      {shown ? (
        <p className="type-body-strong max-w-full break-words text-[var(--ink)]">
          {email}
        </p>
      ) : null}
      <Button
        type="submit"
        label="Send it again"
        kind="outline"
        size="row"
        disabled={pending}
        aria-busy={pending}
      />
      <AuthFeedback state={state} />
    </form>
  )
}
