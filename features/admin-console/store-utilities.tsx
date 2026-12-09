'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Copy, Download, RefreshCw } from 'lucide-react'
import type { StoreControls } from './store-controls-data'
import styles from './store-controls.module.css'

export function StoreUtilities({
  storeId,
  diagnostics
}: {
  storeId: string
  diagnostics: StoreControls | null
}) {
  const router = useRouter()
  const [message, setMessage] = useState('')
  return (
    <div className={styles.utilities}>
      <button type="button" onClick={() => router.refresh()}>
        <RefreshCw size={15} />
        Refresh status
      </button>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(storeId)
            setMessage('Store ID copied.')
          } catch {
            setMessage('Copy unavailable. Use the ID in the page address.')
          }
        }}
      >
        <Copy size={15} />
        Copy ID
      </button>
      <button
        type="button"
        disabled={!diagnostics}
        onClick={() => {
          if (!diagnostics) return
          // Explicit projection: no notes, member emails, credentials or job payloads.
          const payload = {
            storeId,
            exportedAt: new Date().toISOString(),
            cycle: diagnostics.cycle,
            jobs: diagnostics.jobs
          }
          const url = URL.createObjectURL(
            new Blob([JSON.stringify(payload, null, 2)], {
              type: 'application/json'
            })
          )
          const anchor = document.createElement('a')
          anchor.href = url
          anchor.download = `store-${storeId}-diagnostics.json`
          anchor.click()
          URL.revokeObjectURL(url)
          setMessage('Diagnostics downloaded.')
        }}
      >
        <Download size={15} />
        Diagnostics
      </button>
      <span role="status" className={styles.utilityStatus}>
        {message}
      </span>
    </div>
  )
}
