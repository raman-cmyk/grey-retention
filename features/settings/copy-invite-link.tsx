'use client'

import { useCardAnswer } from '@/components/gros/action'
import { Button } from '@/components/gros/button'
import { inviteLink } from '@/features/team/invite-link'

/** Copies an invite's sign-up link, to send by hand; answers in the card. */
export function CopyInviteLink({ email }: { email: string }) {
  const card = useCardAnswer()
  return (
    <Button
      label="Copy link"
      aria-label={`Copy link: ${email}`}
      kind="quiet"
      size="row"
      onClick={async () => {
        const link = inviteLink(window.location.origin, email)
        try {
          await navigator.clipboard.writeText(link)
          card?.tell({ message: `Link copied. Send it to ${email}.` })
        } catch {
          card?.tell({ error: `Your browser blocked copying. Send ${link}` })
        }
      }}
    />
  )
}
