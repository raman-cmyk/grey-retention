'use client'

import { offerCode, showsSuccessCode, type PopupContent } from './content'
import { everyVersion } from './groups'
import { SelectRow } from './panel-rows'

/** Does any shopper get a code here, also when a new visitor gets none? */
export const givesCode = (content: PopupContent) =>
  everyVersion(content).some((c) => offerCode(c.offer) !== null)

/** The owner's rule: the code is sent by email unless he chooses to show it. */
export function CodeDelivery({
  content,
  change,
  readOnly
}: {
  content: PopupContent
  change: (next: PopupContent) => void
  readOnly: boolean
}) {
  if (!givesCode(content)) return null
  return (
    <SelectRow
      label="Code"
      spoken="How visitors get the code"
      field="codeDelivery"
      value={showsSuccessCode(content) ? 'screen' : 'email'}
      disabled={readOnly}
      onChange={(e) =>
        change({
          ...content,
          success: { showCode: e.target.value === 'screen' }
        })
      }
    >
      <option value="email">Sent by email</option>
      <option value="screen">Shown on screen</option>
    </SelectRow>
  )
}
