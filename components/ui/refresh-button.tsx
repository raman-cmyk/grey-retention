'use client'

import { RefreshCw } from 'lucide-react'
import { useFormStatus } from 'react-dom'
import { Button } from './button'

/** Outline `⟳ Refresh` for a page header; put it inside a form with an action. */
export function RefreshButton({ label = 'Refresh' }: { label?: string }) {
  const { pending } = useFormStatus()
  return (
    <Button
      type="submit"
      variant="outline"
      shape="pill"
      disabled={pending}
      aria-busy={pending}
    >
      <RefreshCw className="size-4" aria-hidden />
      {label}
    </Button>
  )
}
