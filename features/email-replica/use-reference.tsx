'use client'
import { useState } from 'react'
import type { Route } from 'next'
import { NavigationLink } from '@/components/gros/navigation-link'
import { buttonClasses } from '@/components/gros/button'
import { ReferenceCampaignModal } from './campaign-modal'

/** Opening the dedicated campaign designer is a deliberate click, never a
 * prefetch side effect. The gallery stays in place behind the modal. */
export function UseReferenceDesign({ id, href }: { id: string; href: Route }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <NavigationLink
        href={href}
        className={buttonClasses('main', 'row')}
        aria-haspopup="dialog"
        onClick={(event) => {
          if (
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey ||
            event.button !== 0
          )
            return
          event.preventDefault()
          setOpen(true)
        }}
      >
        Use this design
      </NavigationLink>
      {open ? (
        <ReferenceCampaignModal
          referenceId={id}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  )
}
