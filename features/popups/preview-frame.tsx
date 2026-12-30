'use client'

import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { cn } from '@/lib/utils'
import type { PopupStep } from './steps'
import { frameSandbox } from './render'
import styles from './editor.module.css'

/**
 * POP-001: a popup preview in GROS. The popup document runs in a frame
 * sandboxed to scripts only (never same-origin, so untrusted template
 * markup can't reach GROS's page, cookies or storage). The page answers
 * only its own frame's messages, and a sign-up in a preview is simulated:
 * nothing is sent anywhere. `simulate` picks which of the three real
 * answers the frame gets; `onEvent` hears every message the frame sends
 * (the "Try it as a visitor" checklist). With `fit` the frame keeps the
 * real desktop (960 px) or phone (375 px) layout and is scaled down to the
 * room it has, so it can sit beside the controls that change it.
 */

/** What the frame sends the page (see `runtime.ts`). */
const frameMessage = z.object({
  gros: z.literal('popup'),
  v: z.literal(1),
  type: z.enum(['ready', 'step', 'close', 'privacy', 'submit']),
  step: z.string().max(40).optional(),
  reason: z.string().max(40).optional(),
  email: z.string().max(254).optional(),
  phone: z.string().max(40).nullable().optional(),
  smsConsent: z.boolean().optional()
})
export type FrameEventType = z.infer<typeof frameMessage>['type']
export type FrameEventData = Omit<
  z.infer<typeof frameMessage>,
  'gros' | 'v' | 'type'
>

/** The three answers a real sign-up can get, simulated in a preview. */
export type SimulatedResult = 'received' | 'duplicate' | 'error'

/** The page → frame `result` message, exactly as the storefront sends it. */
export function simulatedResult(
  simulate: SimulatedResult,
  code: string | null
): {
  gros: 'popup'
  v: 1
  type: 'result'
  ok: boolean
  state: 'received' | 'duplicate' | 'failed'
  code: string | null
  doubleOptIn: boolean
  message: string | null
} {
  if (simulate === 'error')
    return {
      gros: 'popup',
      v: 1,
      type: 'result',
      ok: false,
      state: 'failed',
      code: null,
      doubleOptIn: false,
      message: 'We could not save your sign-up just now. Please try again.'
    }
  return {
    gros: 'popup',
    v: 1,
    type: 'result',
    ok: true,
    state: simulate,
    code,
    doubleOptIn: false,
    message: null
  }
}

export function PreviewFrame({
  document,
  code,
  title,
  initialDevice = 'desktop',
  onEvent,
  simulate = 'received',
  fit = false,
  fill = false,
  store,
  previewStep,
  onStepChange,
  onDeviceChange
}: {
  document: string
  /** The code a preview sign-up shows (the owner's chosen code). */
  code?: string | null
  title: string
  initialDevice?: 'desktop' | 'mobile'
  /** Hears every message the frame sends, after it is checked. */
  onEvent?: (type: FrameEventType, data: FrameEventData) => void
  /** Which answer a sign-up gets. Default: received. */
  simulate?: SimulatedResult
  /** Shrink the real layout to the width available (a side column). */
  fit?: boolean
  /** Fit both dimensions in the studio; other preview consumers keep their height. */
  fill?: boolean
  /** Draws a plain store page behind the popup, with this name on top. */
  store?: string
  previewStep?: PopupStep
  onStepChange?: (step: string) => void
  onDeviceChange?: (device: 'desktop' | 'mobile') => void
}) {
  const [device, setDevice] = useState(initialDevice)
  const [run, setRun] = useState(0)
  const [closedAt, setClosedAt] = useState<string | null>(null)
  const closed = closedAt === (previewStep ?? 'initial')
  const [last, setLast] = useState<string>('')
  const frame = useRef<HTMLIFrameElement>(null)
  const room = useRef<HTMLDivElement>(null)
  const [roomWidth, setRoomWidth] = useState(0)
  const [roomHeight, setRoomHeight] = useState(0)
  useLayoutEffect(() => {
    if (!fit || !room.current) return
    const el = room.current
    const measure = () => {
      setRoomWidth(el.clientWidth)
      setRoomHeight(el.clientHeight)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [fit, fill])
  // Read through refs so the listener is not re-attached on every change.
  const readyRef = useRef(false)
  const runtimeStepRef = useRef<string | null>(null)
  useLayoutEffect(() => {
    readyRef.current = false
    runtimeStepRef.current = null
  }, [document])
  const attachFrame = useCallback((node: HTMLIFrameElement | null) => {
    frame.current = node
    readyRef.current = false
    runtimeStepRef.current = null
  }, [])
  const onEventRef = useRef(onEvent)
  const simulateRef = useRef(simulate)
  const codeRef = useRef(code ?? null)
  const previewStepRef = useRef(previewStep)
  const onStepChangeRef = useRef(onStepChange)
  useLayoutEffect(() => {
    previewStepRef.current = previewStep
    onStepChangeRef.current = onStepChange
    onEventRef.current = onEvent
    simulateRef.current = simulate
    codeRef.current = code ?? null
  }, [onEvent, onStepChange, simulate, code, previewStep])
  const previousCodeRef = useRef(code ?? null)
  useLayoutEffect(() => {
    const codeChanged = previousCodeRef.current !== (code ?? null)
    previousCodeRef.current = code ?? null
    // Natural navigation already reached this step. Do not echo it back and
    // restart the question step or interrupt the visitor's current input.
    if (
      readyRef.current &&
      previewStep &&
      (previewStep !== runtimeStepRef.current || codeChanged)
    )
      frame.current?.contentWindow?.postMessage(
        {
          gros: 'popup',
          v: 1,
          type: 'preview_step',
          step: previewStep,
          code: code ?? null
        },
        '*'
      )
  }, [previewStep, code])

  // A server-rendered srcDoc can finish before this page hydrates. Ask an
  // already-running preview to repeat ready after the listener is attached.
  useLayoutEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return
      const parsed = frameMessage.safeParse(event.data)
      if (!parsed.success) return
      const { type, ...data } = parsed.data
      if (type === 'ready') readyRef.current = true
      if (type === 'ready' && previewStepRef.current)
        frame.current?.contentWindow?.postMessage(
          {
            gros: 'popup',
            v: 1,
            type: 'preview_step',
            step: previewStepRef.current,
            code: codeRef.current
          },
          '*'
        )
      if (type === 'step' && data.step) {
        runtimeStepRef.current = data.step
        setLast(data.step)
      }
      if (type === 'step' && data.step && readyRef.current)
        onStepChangeRef.current?.(data.step)
      if (type === 'close') setClosedAt(previewStepRef.current ?? 'initial')
      if (type === 'submit')
        setTimeout(() => {
          frame.current?.contentWindow?.postMessage(
            simulatedResult(simulateRef.current, codeRef.current),
            '*'
          )
        }, 400)
      onEventRef.current?.(type, {
        step: data.step,
        reason: data.reason,
        email: data.email,
        phone: data.phone,
        smsConsent: data.smsConsent
      })
    }
    window.addEventListener('message', onMessage)
    frame.current?.contentWindow?.postMessage(
      { gros: 'popup', v: 1, type: 'preview_ready' },
      '*'
    )
    return () => window.removeEventListener('message', onMessage)
  }, [])

  const restart = () => {
    setClosedAt(null)
    setLast('')
    setRun((r) => r + 1)
  }

  // The layout's own size, and how much of it fits the room (`fit`).
  const size = device === 'desktop' ? { w: 960, h: 640 } : { w: 375, h: 720 }
  const scale =
    fit && roomWidth > 0
      ? Math.min(
          1,
          roomWidth / size.w,
          fill && roomHeight > 0 ? roomHeight / size.h : 1
        )
      : 1
  const outer = fit
    ? { width: size.w * scale, height: size.h * scale }
    : device === 'desktop'
      ? { width: '100%', minWidth: 720, height: size.h }
      : { width: size.w, height: size.h }
  const inner = fit
    ? { width: size.w, height: size.h, transform: `scale(${scale})` }
    : { width: '100%', height: '100%' }

  return (
    <div
      className={
        fill ? styles.previewFill : 'flex flex-col gap-[var(--space-3)]'
      }
    >
      <div
        className={
          fill
            ? styles.previewToolbar
            : 'flex flex-wrap items-center gap-[var(--space-2)]'
        }
        role="group"
        aria-label="Preview size"
      >
        {(['desktop', 'mobile'] as const).map((d) => (
          <button
            key={d}
            type="button"
            aria-pressed={device === d}
            onClick={() => {
              setDevice(d)
              onDeviceChange?.(d)
              restart()
            }}
            className={cn(
              'type-body-strong inline-flex h-[var(--control-sm)] cursor-pointer items-center rounded-[var(--radius-pill)] px-[var(--space-5)]',
              device === d
                ? 'bg-[var(--forest)] text-[var(--white)]'
                : 'bg-[var(--mist)] text-[var(--ink)]'
            )}
          >
            {d === 'desktop' ? 'Desktop' : 'Mobile'}
          </button>
        ))}
        {closed ? (
          <button
            type="button"
            onClick={restart}
            className="type-body-strong inline-flex h-[var(--control-sm)] cursor-pointer items-center rounded-[var(--radius-pill)] px-[var(--space-3)] text-[var(--stone)]"
          >
            Open it again
          </button>
        ) : null}
        <p className="sr-only" aria-live="polite">
          {closed
            ? 'The visitor closed the popup.'
            : last
              ? `Showing: ${last}`
              : ''}
        </p>
      </div>
      <div
        ref={room}
        className={cn(
          fill
            ? styles.previewRoom
            : 'flex justify-center rounded-[var(--radius-md)]',
          fit
            ? 'overflow-hidden'
            : 'overflow-x-auto bg-[var(--mist)] p-[var(--space-4)]'
        )}
      >
        <div
          className={cn(
            'relative shrink-0 overflow-hidden rounded-[var(--radius-sm)]',
            store ? 'bg-[#dde0d9]' : 'bg-[var(--white)]'
          )}
          style={outer}
        >
          {store ? <StorePage name={store} /> : null}
          <div className="absolute top-0 left-0 origin-top-left" style={inner}>
            {closed ? (
              <div className="flex h-full flex-col items-center justify-center gap-[var(--space-3)] p-[var(--space-6)] text-center">
                <p className="type-body">Closed.</p>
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
                ref={attachFrame}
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
    </div>
  )
}

/** A plain store page: a name on top, a picture and three products. */
export function StorePage({ name }: { name?: string }) {
  return (
    <div className={styles.storePage} aria-hidden="true">
      {name ? <span>{name}</span> : null}
      <i />
      <div>
        <i />
        <i />
        <i />
      </div>
    </div>
  )
}

/**
 * A small, non-interactive picture of a popup (a style card, a row): the
 * real 900 px layout, scaled down to the width of the box it sits in.
 */
export function PreviewThumb({
  document,
  title,
  height = 260,
  viewportWidth = 900,
  viewportHeight,
  className
}: {
  document: string
  title: string
  /** The picture's height in px (its width is the box it sits in). */
  height?: number
  viewportWidth?: number
  /** Keep a complete desktop viewport when the card is wide and shallow. */
  viewportHeight?: number
  className?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    if (!box.current) return
    const el = box.current
    const measure = () => setWidth(el.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const widthScale = width ? width / viewportWidth : 0.4
  const scale = viewportHeight
    ? Math.min(widthScale, height / viewportHeight)
    : widthScale
  return (
    <div
      ref={box}
      className={cn(
        'relative overflow-hidden rounded-[var(--radius-md)] bg-[var(--mist)]',
        className
      )}
      style={{ height }}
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
        style={{
          // Fill the card while retaining enough viewport height for the
          // complete popup. The popup renderer centres the actual design.
          width: viewportHeight && width ? width / scale : viewportWidth,
          height: height / scale,
          transform: `scale(${scale})`
        }}
      />
    </div>
  )
}
