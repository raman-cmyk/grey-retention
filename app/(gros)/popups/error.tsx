'use client'

import { Button } from '@/components/gros/button'
import { StudioDialog } from '@/features/popups/studio-dialog'
import { StudioPage } from '@/features/popups/studio-page'

/** A popup window could not open: what happened, what to do, one button. */
export default function PopupWindowError({ retry }: { retry: () => void }) {
  return (
    <StudioPage>
      <StudioDialog
        title="This did not open"
        foot={<Button label="Try again" onClick={retry} />}
      >
        <p role="alert">
          We could not read this popup just now. Your saved popups and your
          website are not affected.
        </p>
      </StudioDialog>
    </StudioPage>
  )
}
