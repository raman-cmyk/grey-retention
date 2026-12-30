'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Pause, Play, ScanLine } from 'lucide-react'
import { crawlSchema, type LibraryCrawl } from './crawl-data'

export function CrawlControls({ canChange }: { canChange: boolean }) {
  const { refresh } = useRouter()
  const [crawl, setCrawl] = useState<LibraryCrawl | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const previous = useRef('')
  const perform = useCallback(
    async (
      command?: 'start' | 'pause' | 'resume' | 'wake',
      signal?: AbortSignal
    ) => {
      if (command && command !== 'wake') setPending(true)
      try {
        const response = await fetch('/api/v1/admin/library-crawl', {
          method: command ? 'POST' : 'GET',
          cache: 'no-store',
          signal,
          ...(command
            ? {
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ command })
              }
            : {})
        })
        const body = await response.json()
        if (!response.ok)
          throw Error(body.error ?? 'Crawl unavailable. Try again.')
        const next = crawlSchema.nullable().parse(body.crawl)
        setCrawl(next)
        setError('')
        const signature = next
          ? `${next.done}:${next.failed}:${next.layouts}:${next.status}`
          : ''
        if (previous.current && previous.current !== signature) refresh()
        previous.current = signature
      } catch (e) {
        if (!signal?.aborted)
          setError(
            e instanceof Error ? e.message : 'Crawl unavailable. Try again.'
          )
      } finally {
        if (command && command !== 'wake') setPending(false)
      }
    },
    [refresh]
  )
  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(
      () => void perform(undefined, controller.signal),
      0
    )
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [perform])
  useEffect(() => {
    if (crawl?.status !== 'running') return
    const controller = new AbortController()
    let ticks = 0
    const timer = setInterval(() => {
      ticks++
      void perform(
        canChange && ticks % 10 === 0 ? 'wake' : undefined,
        controller.signal
      )
    }, 5000)
    return () => {
      clearInterval(timer)
      controller.abort()
    }
  }, [crawl?.status, perform, canChange])
  const active = crawl?.status === 'running'
  const command = active
    ? 'pause'
    : crawl?.status === 'paused'
      ? 'resume'
      : 'start'
  const text = active
    ? 'Pause'
    : crawl?.status === 'paused'
      ? 'Resume'
      : 'Crawl emails'
  const Icon = active ? Pause : crawl?.status === 'paused' ? Play : ScanLine
  const finished = crawl ? crawl.done + crawl.failed + crawl.skipped : 0
  return (
    <div className="flex flex-wrap items-center gap-4">
      {crawl ? (
        <div className="min-w-48" aria-live="polite">
          <p className="text-sm text-[var(--stone)]">
            {crawl.status === 'completed'
              ? 'Crawled'
              : crawl.status === 'paused'
                ? 'Paused'
                : 'Crawling'}{' '}
            {finished} / {crawl.total} emails · {crawl.layouts} layouts
            {crawl.failed ? ` · ${crawl.failed} failed` : ''}
            {crawl.skipped ? ` · ${crawl.skipped} skipped` : ''}
          </p>
          {active ? (
            <progress
              aria-label="Email crawl progress"
              value={finished}
              max={Math.max(1, crawl.total)}
              className="mt-2 h-1 w-full accent-[var(--forest)]"
            />
          ) : null}
          {crawl.error ? (
            <p className="mt-1 text-xs text-[var(--stone)]">
              Interrupted. Saved progress will resume.
            </p>
          ) : null}
        </div>
      ) : null}
      {canChange ? (
        <button
          type="button"
          disabled={pending}
          aria-busy={pending}
          onClick={() => void perform(command)}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-[var(--forest)] px-4 text-sm font-medium text-white disabled:opacity-60"
        >
          <Icon size={16} />
          {text}
        </button>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-[var(--stone)]">
          {error}
        </p>
      ) : null}
    </div>
  )
}
