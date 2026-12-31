'use client'

import { useEffect, useRef } from 'react'
import type { ReadyView } from './ready-model'
import { frameSandbox } from './render'

/** The two sizes the popup is shown and measured at. */
export const devices = {
  desktop: { w: 1440, h: 900 },
  phone: { w: 375, h: 667 }
} as const
type Device = keyof typeof devices

export type FitResult =
  | 'checking'
  | 'ok'
  /** A size never answered: nothing can be said about it. */
  | 'unknown'
  /** The sizes, and the popup's pages, whose words do not fit. */
  | { failed: Device[]; steps: string[] }

/** How long both sizes get to answer. */
export const fitWaitMs = 15_000

const isFrameMessage = (
  data: unknown
): data is { gros: 'popup'; v: 1; type: string; step?: string; ok?: boolean } =>
  !!data &&
  typeof data === 'object' &&
  (data as { gros?: unknown }).gros === 'popup' &&
  (data as { v?: unknown }).v === 1 &&
  typeof (data as { type?: unknown }).type === 'string'

const post = (frame: HTMLIFrameElement | null, message: object) =>
  frame?.contentWindow?.postMessage({ gros: 'popup', v: 1, ...message }, '*')

/**
 * "Fits desktop and phone": the popup at 1440×900 and 375×667 in two
 * frames nobody sees, taken through every step; each step reports whether
 * it fits its box (the runtime's own fit). Ok once both sizes have
 * reported and every step fits; `unknown` when one never does, so the
 * screen can offer to look again instead of waiting for ever.
 */
export function FitCheck({
  view,
  onResult,
  settleMs = 1500
}: {
  view: Pick<ReadyView, 'steps' | 'document'>
  onResult: (result: FitResult) => void
  settleMs?: number
}) {
  const frames = useRef<Record<Device, HTMLIFrameElement | null>>({
    desktop: null,
    phone: null
  })
  const fits = useRef<Record<Device, Map<string, boolean>>>({
    desktop: new Map(),
    phone: new Map()
  })
  const settled = useRef<Record<Device, boolean>>({
    desktop: false,
    phone: false
  })
  const walked = useRef<Record<Device, boolean>>({
    desktop: false,
    phone: false
  })
  const steps = view.steps.filter((s) => s !== 'teaser')
  const stepsKey = steps.join(',')
  const onResultRef = useRef(onResult)
  useEffect(() => {
    onResultRef.current = onResult
  }, [onResult])
  useEffect(() => {
    const timers: number[] = []
    const late = window.setTimeout(
      () => onResultRef.current('unknown'),
      fitWaitMs
    )
    timers.push(late)
    const report = () => {
      if (!settled.current.desktop || !settled.current.phone) return
      // A size that has not reported yet: `late` speaks for it.
      if (fits.current.desktop.size === 0 || fits.current.phone.size === 0)
        return
      window.clearTimeout(late)
      const failed = (['desktop', 'phone'] as const).filter((d) =>
        [...fits.current[d].values()].some((ok) => !ok)
      )
      const steps = [
        ...new Set(
          failed.flatMap((d) =>
            [...fits.current[d]].filter(([, ok]) => !ok).map(([step]) => step)
          )
        )
      ]
      onResultRef.current(failed.length ? { failed, steps } : 'ok')
    }
    const walk = (device: Device) => {
      if (walked.current[device]) return
      walked.current[device] = true
      for (const s of stepsKey.split(','))
        post(frames.current[device], {
          type: 'preview_step',
          step: s,
          code: null
        })
      timers.push(
        window.setTimeout(() => {
          settled.current[device] = true
          report()
        }, settleMs)
      )
    }
    const onMessage = (event: MessageEvent) => {
      const device = (['desktop', 'phone'] as const).find(
        (d) => frames.current[d]?.contentWindow === event.source
      )
      if (!device || !isFrameMessage(event.data)) return
      if (event.data.type === 'ready') walk(device)
      if (event.data.type === 'fit' && typeof event.data.ok === 'boolean') {
        fits.current[device].set(event.data.step ?? '', event.data.ok)
        report()
      }
    }
    window.addEventListener('message', onMessage)
    for (const frame of Object.values(frames.current))
      post(frame, { type: 'preview_ready' })
    return () => {
      window.removeEventListener('message', onMessage)
      timers.forEach((t) => window.clearTimeout(t))
    }
  }, [stepsKey, settleMs])
  return (
    <div
      className="pointer-events-none fixed top-0 left-[-10000px] opacity-0"
      aria-hidden="true"
    >
      {(['desktop', 'phone'] as const).map((d) => (
        <iframe
          key={d}
          ref={(n) => {
            frames.current[d] = n
          }}
          title={`Fit check (${d} size)`}
          sandbox={frameSandbox}
          referrerPolicy="no-referrer"
          srcDoc={view.document}
          tabIndex={-1}
          style={{ width: devices[d].w, height: devices[d].h }}
        />
      ))}
    </div>
  )
}
