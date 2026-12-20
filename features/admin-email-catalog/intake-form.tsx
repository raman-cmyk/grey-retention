'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/gros/button'
import { acceptedCatalogFiles, catalogFileBytes } from './contracts'

const endpoint = '/api/v1/admin/email-library'

async function post(body: FormData | object) {
  const form = body instanceof FormData
  const result = await fetch(endpoint, {
    method: 'POST',
    ...(form ? {} : { headers: { 'Content-Type': 'application/json' } }),
    body: form ? body : JSON.stringify(body)
  })
  const data = await result.json().catch(() => null)
  if (!result.ok) throw new Error(data?.error || 'The request did not finish.')
  return data as { queued?: number }
}

export function CatalogRefresh({ active }: { active: boolean }) {
  const router = useRouter()
  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh()
    }, 7000)
    return () => window.clearInterval(timer)
  }, [active, router])
  return null
}

export function CatalogIntake({ figmaReady }: { figmaReady: boolean }) {
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<File[]>([])
  const [figmaUrl, setFigmaUrl] = useState('')
  const [operation, setOperation] = useState<'upload' | 'figma' | null>(null)
  const [progress, setProgress] = useState('')
  const [failed, setFailed] = useState<string[]>([])

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (operation || !files.length) return
    setOperation('upload')
    setFailed([])
    let added = 0
    let duplicates = 0
    const failures: string[] = []
    try {
      for (const [index, file] of files.entries()) {
        setProgress(`Uploading ${index + 1} of ${files.length}…`)
        if (file.size > catalogFileBytes) {
          failures.push(`${file.name} exceeds 4 MB.`)
          continue
        }
        const body = new FormData()
        body.set('file', file)
        try {
          const result = await post(body)
          if (result.queued) added++
          else duplicates++
        } catch (error) {
          failures.push(`${file.name} · ${(error as Error).message}`)
        }
      }
      if (added || duplicates) {
        await post({ wake: true }).catch(() => undefined)
        router.refresh()
      }
      setProgress(
        [
          added ? `${added} queued for labels.` : '',
          duplicates ? `${duplicates} already in the library.` : ''
        ]
          .filter(Boolean)
          .join(' ')
      )
      setFailed(failures)
      if (input.current) input.current.value = ''
      setFiles([])
    } finally {
      setOperation(null)
    }
  }

  async function importFigma(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (operation || !figmaUrl.trim()) return
    setOperation('figma')
    setProgress('')
    setFailed([])
    try {
      const result = await post({ figmaUrl })
      setProgress(
        result.queued
          ? 'Figma import queued.'
          : 'This Figma link is already in the queue or library.'
      )
      setFigmaUrl('')
      router.refresh()
    } catch (error) {
      setFailed([(error as Error).message])
    } finally {
      setOperation(null)
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-6 lg:grid-cols-2">
        <form onSubmit={upload} className="space-y-2">
          <label htmlFor="catalog-files" className="text-sm font-semibold">
            Email files
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={input}
              id="catalog-files"
              type="file"
              multiple
              accept={acceptedCatalogFiles}
              className="min-w-0 flex-1 text-sm"
              disabled={operation !== null}
              onChange={(event) =>
                setFiles(Array.from(event.currentTarget.files ?? []))
              }
            />
            <Button
              type="submit"
              disabled={!files.length || !!operation}
              label="Upload and label"
            />
          </div>
          <p className="text-sm text-[var(--stone)]">
            EML, HTML, TXT, PNG, JPG, WebP or PDF. Up to 4 MB per file.
          </p>
        </form>
        <form onSubmit={importFigma} className="space-y-2">
          <label htmlFor="catalog-figma" className="text-sm font-semibold">
            Figma file or frame
          </label>
          <div className="flex gap-2">
            <input
              id="catalog-figma"
              type="url"
              placeholder="https://www.figma.com/design/…"
              className="min-h-11 min-w-0 flex-1 rounded-md border border-[var(--line)] bg-[var(--white)] px-3 text-sm"
              value={figmaUrl}
              onChange={(event) => setFigmaUrl(event.currentTarget.value)}
              disabled={!figmaReady || operation !== null}
            />
            <Button
              type="submit"
              kind="outline"
              disabled={!figmaReady || !figmaUrl.trim() || !!operation}
              label="Import"
            />
          </div>
          <p className="text-sm text-[var(--stone)]">
            {figmaReady
              ? 'Use a file link for a batch or a frame link for one design.'
              : 'Figma file access is pending configuration.'}
          </p>
        </form>
      </div>
      <p
        role="status"
        aria-live="polite"
        className="text-sm text-[var(--stone)]"
      >
        {progress}
      </p>
      {!!failed.length && (
        <ul role="alert" className="list-inside list-disc space-y-1 text-sm">
          {failed.slice(0, 12).map((failure, index) => (
            <li key={index}>{failure}</li>
          ))}
          {failed.length > 12 && (
            <li>{failed.length - 12} more files could not be queued.</li>
          )}
        </ul>
      )}
    </div>
  )
}

export function CatalogRetry({ id }: { id: string }) {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function retry() {
    setPending(true)
    setError('')
    try {
      const result = await post({ retry: id })
      if (!result.queued) setError('This entry is already queued or labelled.')
      router.refresh()
    } catch (cause) {
      setError((cause as Error).message)
    } finally {
      setPending(false)
    }
  }
  return (
    <>
      <button
        type="button"
        className="underline"
        onClick={retry}
        disabled={pending}
      >
        {pending ? 'Retrying…' : 'Retry'}
      </button>
      {error && <span role="alert">{error}</span>}
    </>
  )
}
