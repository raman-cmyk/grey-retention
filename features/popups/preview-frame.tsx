'use client'

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { z } from 'zod'
import { cn } from '@/lib/utils'
import { editSlots, type EditSlot } from './edit-map'
import type { PopupStep } from './steps'
import { frameSandbox } from './render'
import styles from './preview.module.css'

/**
 * POP-001: a popup preview in GROS. The popup document runs in a frame
 * sandboxed to scripts only (never same-origin, so untrusted template
 * markup can't reach GROS's page, cookies or storage). The page answers
 * only its own frame's messages, and a sign-up in a preview is simulated:
 * nothing is sent anywhere. `simulate` picks which of the three real
 * answers the frame gets; `onEvent` hears every message the frame sends
 * (the "Try it as a visitor" checklist).
 *
 * POP-EDIT-001: an edit never flashes. The new document loads in a second,
 * unseen frame, goes to the page and question in view, and only then takes
 * the first one's place. With `fill` the popup keeps its real desktop or
 * phone layout on a store page, scaled to the room it has.
 */

/** What the frame sends the page (see `runtime.ts`). */
const frameMessage = z.object({
  gros: z.literal('popup'),
  v: z.literal(1),
  type: z.enum([
    'ready',
    'step',
    'question',
    'close',
    'privacy',
    'submit',
    'edit'
  ]),
  step: z.string().max(40).optional(),
  question: z.number().int().min(0).max(20).optional(),
  slot: z.enum(editSlots).optional(),
  reason: z.string().max(40).optional(),
  email: z.string().max(254).optional(),
  phone: z.string().max(40).nullable().optional(),
  smsConsent: z.boolean().optional()
})
export type FrameEventType = z.infer<typeof frameMessage>['type']
export type FrameEventData = Omit<
  z.infer<typeof frameMessage>,
  'gros' | 'v' | 'type' | 'question' | 'slot'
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

export type PreviewDevice = 'desktop' | 'mobile'

/** One loaded popup document, and what is known about it. */
type Frame = { id: number; document: string }
type FrameState = {
  node: HTMLIFrameElement | null
  ready: boolean
  /** Its pictures and fonts are in (the frame's own load event). */
  loaded: boolean
  step: string | null
  question: number
  /** Pages we asked for that it has not reached yet. */
  asked: string[]
  /** The shopper moved on from the game: going back needs a new one. */
  played: boolean
  /** Opened again after the end: it starts from its own first page. */
  fresh: boolean
}
const newState = (fresh = false): FrameState => ({
  node: null,
  ready: false,
  loaded: false,
  step: null,
  question: 0,
  asked: [],
  played: false,
  fresh
})

/** A short pause in typing before the preview is drawn again. */
export const redrawMs = 120
/** A slow picture, or a document without the popup runtime, waits no longer. */
export const swapLimitMs = 1200

export function PreviewFrame({
  document,
  code,
  title,
  device: chosenDevice,
  initialDevice = 'desktop',
  onEvent,
  onEdit,
  simulate = 'received',
  fill = false,
  store,
  previewStep,
  onStepChange,
  closedAction
}: {
  document: string
  /** The code a preview sign-up shows (the owner's chosen code). */
  code?: string | null
  title: string
  /** The size, when the page has its own switch; else one is drawn here. */
  device?: PreviewDevice
  initialDevice?: PreviewDevice
  /** Hears every message the frame sends, after it is checked. */
  onEvent?: (type: FrameEventType, data: FrameEventData) => void
  /** Words, a picture or the reward were clicked (an `editable` document). */
  onEdit?: (slot: EditSlot, question: number) => void
  /** Which answer a sign-up gets. Default: received. */
  simulate?: SimulatedResult
  /** Fill the room with a store page; other previews keep their own size. */
  fill?: boolean
  /** Draws a plain store page behind the popup, with this name on top. */
  store?: string
  previewStep?: PopupStep
  onStepChange?: (step: string) => void
  /** One more thing to do once the popup is closed. */
  closedAction?: ReactNode
}) {
  const [ownDevice, setDevice] = useState(initialDevice)
  const device = chosenDevice ?? ownDevice
  const [shown, setShown] = useState<Frame>({ id: 0, document })
  const [next, setNext] = useState<Frame | null>(null)
  const ids = useRef(0)
  const [closedAt, setClosedAt] = useState<string | null>(null)
  const closed = closedAt === (previewStep ?? 'initial')
  const [last, setLast] = useState<string>('')

  const states = useRef(new Map<number, FrameState>())
  const stateOf = useCallback((id: number, fresh?: boolean) => {
    const known = states.current.get(id)
    if (known) return known
    const made = newState(fresh)
    states.current.set(id, made)
    return made
  }, [])

  // Read through refs so the listener is not re-attached on every change.
  const now = useRef({
    shown,
    next,
    onEvent,
    onEdit,
    simulate,
    code: code ?? null,
    previewStep,
    onStepChange
  })
  useLayoutEffect(() => {
    now.current = {
      shown,
      next,
      onEvent,
      onEdit,
      simulate,
      code: code ?? null,
      previewStep,
      onStepChange
    }
  })

  /** Take a frame to the page in view (and its question). */
  const place = useCallback((state: FrameState, question = 0) => {
    const step = now.current.previewStep
    if (!step) return
    state.asked.push(step)
    state.node?.contentWindow?.postMessage(
      {
        gros: 'popup',
        v: 1,
        type: 'preview_step',
        step,
        code: now.current.code,
        ...(step === 'ask' ? { question } : {})
      },
      '*'
    )
  }, [])

  /** The unseen frame takes over once it shows what the first one shows. */
  const swap = useCallback(
    (late = false) => {
      const { shown: old, next: waiting, previewStep: page } = now.current
      if (!waiting) return
      const state = stateOf(waiting.id)
      if (!late) {
        if (!state.ready || !state.loaded || state.asked.length) return
        if (page && state.step !== page) return
      }
      states.current.delete(old.id)
      // At once, not at the next render: a message can come in between.
      now.current.shown = waiting
      now.current.next = null
      setShown(waiting)
      setNext(null)
    },
    [stateOf]
  )

  const redraw = useCallback(
    (source: string) => setNext({ id: ++ids.current, document: source }),
    []
  )
  // An edit: draw it out of sight. One at a time, so typing without a pause
  // still moves the preview along.
  useEffect(() => {
    if (next || shown.document === document) return
    const timer = window.setTimeout(() => redraw(document), redrawMs)
    return () => window.clearTimeout(timer)
  }, [document, shown, next, redraw])
  useEffect(() => {
    if (!next) return
    const timer = window.setTimeout(() => swap(true), swapLimitMs)
    return () => window.clearTimeout(timer)
  }, [next, swap])

  const previousCode = useRef(code ?? null)
  useLayoutEffect(() => {
    const codeChanged = previousCode.current !== (code ?? null)
    previousCode.current = code ?? null
    if (!previewStep) return
    const { shown: front, next: waiting } = now.current
    const state = stateOf(front.id)
    // Natural navigation already reached this step. Do not echo it back and
    // restart the question step or interrupt the visitor's current input.
    if (state.ready && (previewStep !== state.step || codeChanged)) {
      // A game that was played cannot be played twice: get a new one.
      if (previewStep === 'game' && state.played) {
        if (!waiting) redraw(front.document)
      } else place(state)
    }
    const behind = waiting && stateOf(waiting.id)
    if (behind?.ready && previewStep !== behind.step) place(behind)
  }, [previewStep, code, place, redraw, stateOf])

  useLayoutEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const { shown: front, next: waiting } = now.current
      const from = [front, waiting].find((frame) => {
        const node = frame && states.current.get(frame.id)?.node
        return !!node && event.source === node.contentWindow
      })
      if (!from) return
      const parsed = frameMessage.safeParse(event.data)
      if (!parsed.success) return
      const { type, question, slot, ...data } = parsed.data
      const state = stateOf(from.id)
      const seen = from === front
      let answered = false
      if (type === 'question' && question !== undefined)
        state.question = question
      if (type === 'step' && data.step) {
        // The answer to a page we asked for, or the shopper's own move.
        const at = state.asked.indexOf(data.step)
        if (state.step === 'game' && at < 0) state.played = true
        state.asked = at < 0 ? [] : state.asked.slice(at + 1)
        answered = state.asked.length > 0
        state.step = data.step
      }
      if (type === 'ready') {
        state.ready = true
        if (seen && state.fresh) {
          state.fresh = false
          if (state.step) now.current.onStepChange?.(state.step)
        } else {
          // The question the owner looks at stays when the words change.
          const old = stateOf(front.id)
          const stays = !seen && old.step === 'ask'
          place(state, stays ? old.question : state.question)
        }
      }
      if (!seen) return swap()
      if (type === 'step' && data.step) {
        setLast(data.step)
        if (state.ready && !answered) now.current.onStepChange?.(data.step)
      }
      if (type === 'edit') {
        if (slot) now.current.onEdit?.(slot, state.question)
        return
      }
      if (type === 'close') setClosedAt(now.current.previewStep ?? 'initial')
      if (type === 'submit')
        setTimeout(() => {
          state.node?.contentWindow?.postMessage(
            simulatedResult(now.current.simulate, now.current.code),
            '*'
          )
        }, 400)
      now.current.onEvent?.(type, {
        step: data.step,
        reason: data.reason,
        email: data.email,
        phone: data.phone,
        smsConsent: data.smsConsent
      })
    }
    window.addEventListener('message', onMessage)
    // A server-rendered srcDoc can finish before this page hydrates. Ask an
    // already-running preview to repeat ready now that someone listens.
    stateOf(now.current.shown.id).node?.contentWindow?.postMessage(
      { gros: 'popup', v: 1, type: 'preview_ready' },
      '*'
    )
    return () => window.removeEventListener('message', onMessage)
  }, [place, stateOf, swap])

  const reopen = () => {
    setClosedAt(null)
    setLast('')
    // Closed on the way: still where it was, like on the store. After the
    // thank-you, or in a rehearsal, it starts over.
    if (previewStep && previewStep !== 'success') return
    const frame = { id: ++ids.current, document }
    states.current.delete(shown.id)
    stateOf(frame.id, true)
    setNext(null)
    setShown(frame)
  }

  const frames = (
    <>
      {(next ? [shown, next] : [shown]).map((frame) => {
        const seen = frame === shown
        const hidden = !seen || closed
        return (
          <iframe
            key={frame.id}
            ref={(node) => {
              if (node) stateOf(frame.id).node = node
              else {
                const state = states.current.get(frame.id)
                if (state) state.node = null
              }
            }}
            title={seen ? title : `${title} (loading)`}
            sandbox={frameSandbox}
            referrerPolicy="no-referrer"
            srcDoc={frame.document}
            inert={hidden}
            aria-hidden={hidden || undefined}
            data-hidden={hidden}
            className={styles.frame}
            onLoad={() => {
              const state = stateOf(frame.id)
              state.loaded = true
              swap()
              // Our runtime speaks before the page is loaded; a document
              // that has not (a plain original) has nothing more to say.
              window.setTimeout(() => {
                if (!state.ready && now.current.next?.id === frame.id)
                  swap(true)
              }, 100)
            }}
          />
        )
      })}
      {closed ? (
        <div className={styles.closed}>
          <button type="button" onClick={reopen}>
            Open it again
          </button>
          {closedAction}
        </div>
      ) : null}
    </>
  )
  const state = (
    <p className="sr-only" aria-live="polite">
      {closed
        ? 'The visitor closed the popup.'
        : last
          ? `Showing: ${last}`
          : ''}
    </p>
  )
  if (fill)
    return (
      <PreviewStage device={device} store={store}>
        {frames}
        {state}
      </PreviewStage>
    )
  return (
    <div className="flex flex-col gap-[var(--space-3)]">
      {chosenDevice ? null : (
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
                'type-body-strong inline-flex h-[var(--control-sm)] cursor-pointer items-center rounded-[var(--radius-pill)] px-[var(--space-5)]',
                device === d
                  ? 'bg-[var(--forest)] text-[var(--white)]'
                  : 'bg-[var(--mist)] text-[var(--ink)]'
              )}
            >
              {d === 'desktop' ? 'Desktop' : 'Mobile'}
            </button>
          ))}
        </div>
      )}
      <div className="flex justify-center overflow-x-auto rounded-[var(--radius-md)] bg-[var(--mist)] p-[var(--space-4)]">
        <div
          className="relative shrink-0 overflow-hidden rounded-[var(--radius-sm)] bg-[var(--white)]"
          style={
            device === 'desktop'
              ? { width: '100%', minWidth: 720, height: 640 }
              : { width: 375, height: 720 }
          }
        >
          {store ? <StorePage name={store} /> : null}
          {frames}
        </div>
      </div>
      {state}
    </div>
  )
}

/**
 * The screen a popup is seen on, for a room of this size: a laptop window
 * as wide as the room allows, or a phone; never drawn larger than life.
 */
export function stageSize(
  device: PreviewDevice,
  room: { width: number; height: number }
) {
  const least = device === 'desktop' ? { w: 960, h: 640 } : { w: 375, h: 667 }
  if (!room.width || !room.height) return { ...least, scale: 1 }
  const scale = Math.min(1, room.width / least.w, room.height / least.h)
  if (device === 'mobile') return { ...least, scale }
  return {
    w: Math.min(1440, Math.round(room.width / scale)),
    h: Math.min(900, Math.round(room.height / scale)),
    scale
  }
}

/** The store page with whatever stands on it, scaled to the room it has. */
export function PreviewStage({
  device,
  store,
  children
}: {
  device: PreviewDevice
  store?: string
  children: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () =>
      setRoom({ width: el.clientWidth, height: el.clientHeight })
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const { w, h, scale } = stageSize(device, room)
  return (
    <div ref={box} className={styles.room}>
      <div
        className={styles.screen}
        data-device={device}
        style={{ width: w * scale, height: h * scale }}
      >
        <div
          className={styles.page}
          style={{ width: w, height: h, transform: `scale(${scale})` }}
        >
          <StorePage name={store} />
          {children}
        </div>
      </div>
    </div>
  )
}

/** A plain store page: a name and menu, a picture and a row of products. */
export function StorePage({ name }: { name?: string }) {
  return (
    <div className={styles.store} aria-hidden="true">
      <header>
        <b>{name}</b>
        <i />
        <i />
        <i />
      </header>
      <i />
      <div>
        {[0, 1, 2, 3].map((n) => (
          <span key={n}>
            <i />
            <i />
            <i />
          </span>
        ))}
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
