'use client'

import { useRouter } from 'next/navigation'
import { ActionButton, type ActionResult } from '@/components/gros/action'
import { checkNeedsNow } from './actions'

/** Looks at every need again now, then shows what it found. */
export function CheckNow() {
  const router = useRouter()
  const check = async (): Promise<ActionResult> => {
    const result = await checkNeedsNow().catch(() => null)
    if (!result) return { error: 'GROS could not check just now. Try again' }
    if (!result.ok) return { error: result.message }
    router.refresh()
    return { message: 'Checked just now' }
  }
  return (
    // The page is white, so its second action is mist.
    <div className="[&_button]:bg-[var(--mist)] [&_button]:text-[var(--ink)]">
      <ActionButton action={check} label="Check now" />
    </div>
  )
}
