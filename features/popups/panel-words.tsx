'use client'

import { StepSettings } from './editor-settings'
import type { PanelProps } from './panel'

/** POP-EDIT-001: the words of the page in view. */
export function WordsPanel(props: PanelProps) {
  return <StepSettings {...props} name="" setName={() => {}} />
}
