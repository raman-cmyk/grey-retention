'use client'

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode
} from 'react'
import { useRouter } from 'next/navigation'
import { Button, buttonClasses } from '@/components/gros/button'
import {
  acceptedCatalogFiles,
  catalogAdminEndpoint,
  catalogFileBytes,
  catalogOrigins,
  originNames
} from './contracts'

async function post(body: FormData | object) {
  const form = body instanceof FormData
  const result = await fetch(catalogAdminEndpoint, {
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

export function CatalogIntake({
  figmaReady,
  toolbar
}: {
  figmaReady: boolean
  /** The search row, drawn beside the Add emails button. */
  toolbar: ReactNode
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<File[]>([])
  const [origin, setOrigin] = useState('')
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
        if (origin) body.set('origin', origin)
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

  const chosen =
    files.length === 0
      ? 'No files chosen'
      : files.length === 1
        ? files[0].name
        : `${files.length} files`

  return (
    <div className="flex flex-col gap-[var(--space-5)]">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">{toolbar}</div>
        <Button
          kind={open ? 'outline' : 'main'}
          size="row"
          label={open ? 'Close' : 'Add emails'}
          aria-expanded={open}
          aria-controls="catalog-intake"
          onClick={() => setOpen((value) => !value)}
        />
      </div>
      <div
        id="catalog-intake"
        hidden={!open}
        className="rounded-[var(--radius-lg)] bg-[var(--white)] p-[var(--space-7)]"
      >
        <div className="grid gap-[var(--space-8)] lg:grid-cols-2">
          <form onSubmit={upload} className="flex flex-col gap-3">
            <h2 className="type-body-strong">Upload files</h2>
            <div className="flex flex-wrap items-center gap-3">
              <label
                htmlFor="catalog-files"
                className={`${buttonClasses('outline', 'row')} ${operation ? 'pointer-events-none opacity-40' : ''}`}
              >
                Choose files
              </label>
              <input
                ref={input}
                id="catalog-files"
                type="file"
                multiple
                accept={acceptedCatalogFiles}
                className="sr-only"
                disabled={operation !== null}
                onChange={(event) =>
                  setFiles(Array.from(event.currentTarget.files ?? []))
                }
              />
              <select
                aria-label="Where these emails are from"
                value={origin}
                disabled={operation !== null}
                onChange={(event) => setOrigin(event.currentTarget.value)}
                className="h-11 cursor-pointer rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--white)] px-4 text-[15px]"
              >
                <option value="">Source</option>
                {catalogOrigins.map((value) => (
                  <option key={value} value={value}>
                    {originNames[value]}
                  </option>
                ))}
              </select>
              <span className="type-caption min-w-0 flex-1 truncate text-[var(--stone)]">
                {chosen}
              </span>
              <Button
                type="submit"
                size="row"
                disabled={!files.length || !!operation}
                aria-busy={operation === 'upload'}
                label="Upload"
              />
            </div>
            <p className="type-caption text-[var(--stone)]">
              EML, HTML, TXT, images or PDF · 4 MB each
            </p>
          </form>
          <form onSubmit={importFigma} className="flex flex-col gap-3">
            <h2 className="type-body-strong">Import from Figma</h2>
            <div className="flex gap-3">
              <input
                id="catalog-figma"
                type="url"
                aria-label="Figma file or frame link"
                placeholder="Figma file or frame link"
                className="h-11 min-w-0 flex-1 rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--white)] px-4 text-[15px] disabled:bg-[var(--mist)]"
                value={figmaUrl}
                onChange={(event) => setFigmaUrl(event.currentTarget.value)}
                disabled={!figmaReady || operation !== null}
              />
              <Button
                type="submit"
                kind="outline"
                size="row"
                disabled={!figmaReady || !figmaUrl.trim() || !!operation}
                aria-busy={operation === 'figma'}
                label="Import"
              />
            </div>
            {figmaReady ? null : (
              <p className="type-caption text-[var(--stone)]">
                Figma is not connected yet
              </p>
            )}
          </form>
        </div>
        <p
          role="status"
          aria-live="polite"
          className="type-caption mt-4 text-[var(--stone)] empty:hidden"
        >
          {progress}
        </p>
        {!!failed.length && (
          <ul
            role="alert"
            className="type-caption mt-3 flex list-inside list-disc flex-col gap-1 text-[var(--signal-ink)]"
          >
            {failed.slice(0, 12).map((failure, index) => (
              <li key={index}>{failure}</li>
            ))}
            {failed.length > 12 && (
              <li>{failed.length - 12} more files could not be queued.</li>
            )}
          </ul>
        )}
      </div>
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
        className="cursor-pointer font-semibold text-[var(--forest)] underline underline-offset-2"
        onClick={retry}
        disabled={pending}
        aria-busy={pending}
      >
        Retry
      </button>
      {error && <span role="alert">{error}</span>}
    </>
  )
}
