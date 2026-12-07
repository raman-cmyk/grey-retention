'use client'

import { Monitor, RotateCcw, Smartphone } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { frameSandbox } from './render'

/**
 * POP-001: a popup preview in GROS. The popup document runs in a frame
 * sandboxed to scripts only (never same-origin, so untrusted template
 * markup can't reach GROS's page, cookies or storage). The page answers
 * only its own frame's messages, and a sign-up in a preview is simulated:
 * nothing is sent anywhere.
 */
export function PreviewFrame({
  document,
  code,
  title,
  initialDevice = 'desktop'
}: {
  document: string
  /** The code a preview sign-up shows (the owner's chosen code). */
  code?: string | null
  title: string
  initialDevice?: 'desktop' | 'mobile'
}) {
  const [device, setDevice] = useState(initialDevice)
  const [run, setRun] = useState(0)
  const [closed, setClosed] = useState(false)
  const [last, setLast] = useState<string>('')
  const frame = useRef<HTMLIFrameElement>(null)

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return
      const m = event.data as {
        gros?: string
        v?: number
        type?: string
        step?: string
        reason?: string
      }
      if (!m || m.gros !== 'popup' || m.v !== 1) return
      if (m.type === 'step' && m.step) setLast(m.step)
      if (m.type === 'close') setClosed(true)
      if (m.type === 'submit')
        setTimeout(() => {
          frame.current?.contentWindow?.postMessage(
            {
              gros: 'popup',
              v: 1,
              type: 'result',
              ok: true,
              state: 'received',
              code: code ?? null,
              doubleOptIn: false
            },
            '*'
          )
        }, 400)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [code])

  const restart = () => {
    setClosed(false)
    setLast('')
    setRun((r) => r + 1)
  }

  return (
    <div className="flex flex-col gap-[var(--space-3)]">
      <div
        className="flex flex-wrap items-center gap-[var(--space-2)]"
        role="group"
        aria-label="Preview size"
      >
        {(['desktop', 'mobile'] as const).map((d) => (
          <button
            key={d}
            type="button"
            aria-pressed={device === d}
            onClick={() => setDevice(d)}
            className={cn(
              'type-body-strong inline-flex h-[var(--control-sm)] cursor-pointer items-center gap-[var(--space-2)] rounded-[var(--radius-pill)] px-[var(--space-5)]',
              device === d
                ? 'bg-[var(--forest)] text-[var(--white)]'
                : 'bg-[var(--mist)] text-[var(--ink)]'
            )}
          >
            {d === 'desktop' ? (
              <Monitor aria-hidden size={18} />
            ) : (
              <Smartphone aria-hidden size={18} />
            )}
            {d === 'desktop' ? 'Desktop' : 'Mobile'}
          </button>
        ))}
        <button
          type="button"
          onClick={restart}
          className="type-body-strong inline-flex h-[var(--control-sm)] cursor-pointer items-center gap-[var(--space-2)] rounded-[var(--radius-pill)] bg-transparent px-[var(--space-3)] text-[var(--stone)]"
        >
          <RotateCcw aria-hidden size={18} />
          Restart preview
        </button>
        <p className="type-caption text-[var(--stone)]" aria-live="polite">
          {closed
            ? 'The visitor closed the popup.'
            : last
              ? `Showing: ${last}`
              : ''}
        </p>
      </div>
      <div className="flex justify-center overflow-x-auto rounded-[var(--radius-md)] bg-[var(--mist)] p-[var(--space-4)]">
        <div
          className="relative shrink-0 overflow-hidden rounded-[var(--radius-sm)] bg-[var(--white)]"
          style={
            device === 'desktop'
              ? { width: '100%', minWidth: 720, height: 640 }
              : { width: 375, height: 720 }
          }
        >
          {closed ? (
            <div className="flex h-full flex-col items-center justify-center gap-[var(--space-3)] p-[var(--space-6)] text-center">
              <p className="type-body">
                Closed. On your website it stays closed for the days you set.
              </p>
              <button
                type="button"
                onClick={restart}
                className="type-body-strong cursor-pointer underline"
              >
                Open it again
              </button>
            </div>
          ) : (
            <iframe
              key={`${run}-${device}`}
              ref={frame}
              title={title}
              sandbox={frameSandbox}
              referrerPolicy="no-referrer"
              srcDoc={document}
              className="block h-full w-full border-0"
            />
          )}
        </div>
      </div>
    </div>
  )
}

/** A small, non-interactive picture of a popup for a gallery card. */
export function PreviewThumb({
  document,
  title
}: {
  document: string
  title: string
}) {
  return (
    <div
      className="relative h-[260px] overflow-hidden rounded-[var(--radius-md)] bg-[var(--mist)]"
      aria-hidden
    >
      <iframe
        title={title}
        tabIndex={-1}
        sandbox={frameSandbox}
        referrerPolicy="no-referrer"
        srcDoc={document}
        loading="lazy"
        className="pointer-events-none absolute top-0 left-0 origin-top-left border-0"
        style={{ width: 900, height: 650, transform: 'scale(0.4)' }}
      />
    </div>
  )
}
