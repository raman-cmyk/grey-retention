'use client'

import { useState } from 'react'

/**
 * For buttons that share one busy state (Save for later, Go live): only the
 * pressed one shows the working animation. Spread it on each button that
 * starts work: `<button {...working('save')} disabled={busy}>`. A button with
 * a busy state of its own needs only `aria-busy={busy}`.
 */
export function usePressed(busy: boolean) {
  const [pressed, setPressed] = useState<string | null>(null)
  return (id: string) => ({
    'aria-busy': busy && pressed === id,
    onClickCapture: () => setPressed(id)
  })
}
