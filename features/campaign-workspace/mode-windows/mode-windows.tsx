'use client'

import { X } from 'lucide-react'
import {
  useCallback,
  useLayoutEffect,
  useId,
  useRef,
  useState,
  type CSSProperties
} from 'react'

import { LoadingSignal } from '@/components/gros/loading-signal'
import { Stage } from './stage'
import { autopilotScene, manualScene } from './scenes'
import styles from './mode-windows.module.css'

export type CampaignMode = 'manual' | 'autopilot'
/** Where on the screen something is, in pixels. */
export type Spot = { x: number; y: number }

const words = {
  autopilot: {
    title: 'Autopilot',
    lead: 'GROS runs your campaigns for you.',
    beats: [
      ['Learns from your past campaigns', 'It reads what you sent before.'],
      [
        'Goes through your drafts with you',
        'You say which are final and which to keep. No old draft goes out before you answer.'
      ],
      [
        'Plans, makes and schedules the rest',
        'Inside your discount limit, your do’s and don’ts and your closed days. It does not ask for each one.'
      ]
    ],
    also: 'Change, move or pull back any campaign before it goes out.',
    start: 'Turn on Autopilot',
    already: 'Open Autopilot'
  },
  manual: {
    title: 'Manual',
    lead: 'You run your campaigns. GROS helps.',
    beats: [
      ['GROS suggests', 'Ideas for what to send, and emails when you ask.'],
      ['You pick the day', 'Move a campaign to any open day.'],
      ['You schedule it', 'Nothing is scheduled until you do it.']
    ],
    also: 'Turn on Autopilot later.',
    start: 'Switch to Manual',
    already: 'Done'
  }
} as const

/**
 * The window of one mode: what GROS does in it, what the owner can do, and
 * the button that turns it on. Closing it changes nothing.
 */
export function ModeWindow({
  mode,
  current: now,
  from,
  home,
  busy,
  error,
  leaving,
  onConfirm,
  onClose
}: {
  mode: CampaignMode
  current: CampaignMode | 'paused'
  /** The clicked button; the window opens out of it. */
  from: Spot
  /** The Autopilot chat is on the page behind this window. */
  home: boolean
  busy: boolean
  error: string
  /** Autopilot is on: the ring opens over the screen. */
  leaving: Spot | null
  onConfirm: () => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const main = useRef<HTMLButtonElement>(null)
  const pressed = useRef<EventTarget | null>(null)
  const id = useId()
  const [beat, setBeat] = useState(0)
  const [opening, setOpening] = useState(true)
  // The words stay as they were clicked, also while the change is saved.
  const [current] = useState(now)
  const text = words[mode]
  const on = mode === current
  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog || dialog.open) return
    dialog.showModal()
    const box = dialog.getBoundingClientRect()
    const x = from.x - box.left
    const y = from.y - box.top
    const reach = Math.hypot(
      Math.max(x, box.width - x),
      Math.max(y, box.height - y)
    )
    dialog.style.setProperty('--from-x', `${x}px`)
    dialog.style.setProperty('--from-y', `${y}px`)
    dialog.style.setProperty('--reach', `${Math.ceil(reach)}px`)
    main.current?.focus({ preventScroll: true })
    // Closed while still on the page, so the browser gives the focus back.
    return () => dialog.close()
  }, [from])
  const close = () => {
    if (!busy && !leaving) onClose()
  }
  const showBeat = useCallback((next: number) => setBeat(next), [])
  const other = current === 'autopilot' ? 'Autopilot' : 'Manual'
  return (
    <dialog
      ref={ref}
      className={`${styles.window} ${styles[mode]}`}
      data-opening={opening}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-lead`}
      onAnimationEnd={(event) => {
        // The shade behind the window ends first, and also reports here.
        if (event.target === event.currentTarget && !event.pseudoElement)
          setOpening(false)
      }}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      onPointerDown={(event) => {
        pressed.current = event.target
      }}
      onClick={(event) => {
        if (
          event.target !== event.currentTarget ||
          pressed.current !== event.currentTarget
        )
          return
        const box = event.currentTarget.getBoundingClientRect()
        const inside =
          event.clientX >= box.left &&
          event.clientX <= box.right &&
          event.clientY >= box.top &&
          event.clientY <= box.bottom
        if (!inside) close()
      }}
    >
      <div className={styles.side}>
        <h2 id={`${id}-title`}>{text.title}</h2>
        <div className={styles.words}>
          <p id={`${id}-lead`} className={styles.lead}>
            {text.lead}
          </p>
          <ol className={styles.beats}>
            {text.beats.map(([title, line], i) => (
              <li key={title} data-on={i <= beat}>
                <strong>{title}</strong>
                <span>{line}</span>
              </li>
            ))}
          </ol>
          <p className={styles.also}>
            <strong>You can always</strong>{' '}
            {text.also.charAt(0).toLowerCase() + text.also.slice(1)}
          </p>
          {mode === 'manual' && current === 'autopilot' ? (
            <p className={styles.also}>
              <strong>Already scheduled campaigns stay scheduled.</strong> Pull
              back the ones you do not want to send.
            </p>
          ) : null}
          {error ? (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          ) : null}
        </div>
        <div className={styles.actions}>
          <button
            ref={main}
            type="button"
            className={styles.main}
            aria-disabled={busy || !!leaving}
            aria-busy={busy}
            onClick={onConfirm}
          >
            {on ? (home ? 'Done' : text.already) : text.start}
          </button>
          {on ? null : (
            <button
              type="button"
              className={styles.quiet}
              disabled={busy || !!leaving}
              onClick={close}
            >
              {current === 'paused' ? 'Not now' : `Stay on ${other}`}
            </button>
          )}
        </div>
      </div>
      <div className={styles.scene}>
        <Stage
          scene={mode === 'autopilot' ? autopilotScene : manualScene}
          first={3}
          onBeat={showBeat}
        />
        <button
          type="button"
          className={styles.close}
          aria-label="Close"
          disabled={busy || !!leaving}
          onClick={close}
        >
          <X size={22} aria-hidden="true" />
        </button>
      </div>
      {leaving ? (
        <div
          className={styles.through}
          style={
            {
              '--through-x': `${leaving.x}px`,
              '--through-y': `${leaving.y}px`
            } as CSSProperties
          }
        >
          <span />
          <span />
          <div>
            <LoadingSignal words="Opening GROS" />
          </div>
        </div>
      ) : null}
    </dialog>
  )
}

/** The middle of the ring, so that the screen opens out of it. */
export function ringSpot(): Spot {
  const box = document
    .querySelector('dialog[open] [data-part="ring"] svg')
    ?.getBoundingClientRect()
  return box?.width
    ? { x: box.left + box.width / 2, y: box.top + box.height / 2 }
    : { x: innerWidth / 2, y: innerHeight / 2 }
}
