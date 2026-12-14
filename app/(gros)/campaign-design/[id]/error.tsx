'use client'

import { Button } from '@/components/gros/button'
import { AppPage } from '@/components/gros/nav'
import { ErrorState } from '@/components/gros/states'

/** The campaign design could not open: what happened, one button. */
export default function CampaignDesignError({ retry }: { retry: () => void }) {
  return (
    <AppPage current="plan" title="Campaign design" hideHeading>
      <ErrorState
        title="This campaign design did not open"
        reason="We could not read it just now. Your work is saved."
        action={<Button label="Try again" onClick={retry} />}
      />
    </AppPage>
  )
}
