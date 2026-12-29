'use client'

import { ActionButton } from '@/components/gros/action'
import { setPhotoHidden } from './photo-actions'

/** The owner hides one photo from emails and popups, or shows it again. */
export function PhotoButton({
  url,
  name,
  hidden
}: {
  url: string
  /** What the photo shows, for screen readers. */
  name: string
  hidden: boolean
}) {
  const label = hidden ? 'Show again' : 'Hide'
  return (
    <ActionButton
      action={setPhotoHidden}
      label={label}
      spokenLabel={`${label}: ${name}`}
      kind="quiet"
      size="row"
      fields={{ url, hide: hidden ? 'no' : 'yes' }}
    />
  )
}
