'use client'

import { Button } from '@/components/gros/button'
import { AppPage } from '@/components/gros/nav'
import { ErrorState } from '@/components/gros/states'

/** Popups could not open: what happened, what to do, one button. */
export default function PopupsError({ retry }: { retry: () => void }) {
  return (
    <AppPage current="popups" title="Popups">
      <ErrorState
        title="Popups did not open"
        reason="We could not read your popups just now. Your saved popups and your website are not affected."
        action={<Button label="Try again" onClick={retry} />}
      />
    </AppPage>
  )
}
