'use client'

import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import { buttonClasses } from '@/components/gros/button'
import { useHydrated } from '@/components/ui/use-hydrated'
import {
  catalogAdminEndpoint,
  catalogFileBytes
} from '@/features/admin-email-catalog/contracts'
import { packFiles, packLimit } from './model'

async function post(body: FormData | string) {
  const answer = await fetch(catalogAdminEndpoint, {
    method: 'POST',
    ...(typeof body === 'string'
      ? { headers: { 'Content-Type': 'application/json' } }
      : {}),
    body
  })
  if (answer.ok) return
  const said = (await answer.json().catch(() => null)) as {
    error?: string
  } | null
  throw new Error(said?.error || 'It could not be uploaded. Try again.')
}

/**
 * PACK-001: choose files and they go in the pack, in the order chosen. Each
 * one is also saved in the Email library, where GROS reads and labels it.
 */
export function PackUpload({ pack, room }: { pack: string; room: number }) {
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  // Files chosen before the page's JavaScript runs would be lost.
  const off = !useHydrated() || busy || room < 1
  const [progress, setProgress] = useState('')
  const [failed, setFailed] = useState<string[]>([])

  async function upload(files: File[]) {
    if (busy || !files.length) return
    setBusy(true)
    const failures: string[] = []
    let added = 0
    for (const [index, file] of files.entries()) {
      if (added >= room) {
        failures.push(`${file.name}: no room, a pack holds ${packLimit}.`)
        continue
      }
      setProgress(`Uploading ${index + 1} of ${files.length}`)
      if (file.size > catalogFileBytes) {
        failures.push(`${file.name}: larger than 4 MB.`)
        continue
      }
      const body = new FormData()
      body.set('file', file)
      body.set('pack', pack)
      try {
        await post(body)
        added++
      } catch (error) {
        failures.push(`${file.name}: ${(error as Error).message}`)
      }
    }
    if (added) await post(JSON.stringify({ wake: true })).catch(() => undefined)
    setProgress(added ? `${added} added.` : '')
    setFailed(failures)
    setBusy(false)
    if (input.current) input.current.value = ''
    router.refresh()
  }

  return (
    <div className="flex flex-col gap-[var(--space-2)]">
      <div className="flex flex-wrap items-center gap-[var(--space-4)]">
        <label
          htmlFor="pack-files"
          className={`${buttonClasses('main', 'row')} focus-within:ring-2 ${off ? 'pointer-events-none opacity-40' : ''}`}
          aria-busy={busy}
        >
          Upload emails
          <input
            ref={input}
            id="pack-files"
            type="file"
            multiple
            accept={packFiles}
            className="sr-only"
            disabled={off}
            onChange={(event) =>
              void upload(Array.from(event.currentTarget.files ?? []))
            }
          />
        </label>
        <p className="type-caption text-[var(--stone)]">
          {room < 1
            ? `The pack is full: ${packLimit} emails`
            : 'Pictures or HTML, 4 MB each'}
        </p>
        <p role="status" className="type-caption empty:hidden">
          {progress}
        </p>
      </div>
      {failed.length ? (
        <ul role="alert" className="type-caption text-[var(--signal-ink)]">
          {failed.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
