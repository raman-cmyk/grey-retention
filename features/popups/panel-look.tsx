'use client'

import { ChatPhotoPicker } from './chat-photo-picker'
import type { PanelProps } from './panel'

/** POP-EDIT-001: picture, logo, colours and fonts. */
export function LookPanel(
  props: PanelProps & {
    dirty: boolean
    /** Moves the popup to a newer version of its style. */
    onUpgrade: () => void
    /** Offers the brand's own colours, fonts and logo again. */
    onReset: () => void
  }
) {
  return (
    <ChatPhotoPicker
      content={props.draft}
      view={props.view}
      disabled={props.readOnly}
      onChange={props.changeDraft}
    />
  )
}
