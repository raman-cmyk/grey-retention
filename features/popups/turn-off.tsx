'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { setBrandPopupStatus } from './actions'
import { Answer } from './controls'
import styles from './studio.module.css'

/** Turns a live popup off (it can be turned on again any time). */
export function TurnOff({ id }: { id: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <>
      <button
        type="button"
        className={styles.rowButton}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await setBrandPopupStatus(id, 'pause')
            setError(result.error ?? null)
            if (!result.error) router.refresh()
          })
        }
      >
        {pending ? 'Turning off…' : 'Turn off'}
      </button>
      <Answer error={error} />
    </>
  )
}
