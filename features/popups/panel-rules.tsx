'use client'

import { DisplaySettings } from './editor-settings'
import type { PanelProps } from './panel'

/** The website and page addresses, as typed: one per line. */
export type Addresses = { origins: string; include: string; exclude: string }

/** POP-EDIT-001: who sees it, when and where, and where sign-ups go. */
export function RulesPanel(
  props: PanelProps & {
    addresses: Addresses
    changeAddresses: (next: Partial<Addresses>) => void
  }
) {
  return (
    <DisplaySettings
      {...props}
      currentContent={props.draft}
      advancedOpen
      setAdvancedOpen={() => {}}
      origins={props.addresses.origins}
      setOrigins={(origins) => props.changeAddresses({ origins })}
      include={props.addresses.include}
      setInclude={(include) => props.changeAddresses({ include })}
      exclude={props.addresses.exclude}
      setExclude={(exclude) => props.changeAddresses({ exclude })}
      revision={props.view.popup.revision}
      dirty={false}
      pending={props.readOnly}
      say={() => {}}
    />
  )
}
