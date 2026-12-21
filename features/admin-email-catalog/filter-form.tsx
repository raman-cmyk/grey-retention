'use client'

import type { ReactNode } from 'react'

/**
 * ADM-EMAIL-CATALOG-004: picking a filter applies it right away. Typing in
 * the search box still waits for Search or Enter, so the page does not reload
 * on every letter.
 */
export function FilterForm({
  action,
  children
}: {
  action: string
  children: ReactNode
}) {
  return (
    <form
      action={action}
      role="search"
      className="flex flex-col gap-3"
      onChange={(event) => {
        if (event.target instanceof HTMLSelectElement)
          event.currentTarget.requestSubmit()
      }}
    >
      {children}
    </form>
  )
}
