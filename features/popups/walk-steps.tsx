'use client'

import { ArrowLeft, ArrowRight, Pause, Play, RotateCcw, X } from 'lucide-react'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode
} from 'react'
import { createPortal } from 'react-dom'
import { grosRoot } from '@/components/gros/font'
import { cn } from '@/lib/utils'
import { fullDocument } from './bare-document'
import { PreviewFrame } from './preview-frame'
import { documentSteps, isPopupStep, stepLabel, type PopupStep } from './steps'
import styles from './walk-steps.module.css'

/**
 * POP-WALK-001: "See the steps". Wherever a popup is shown, one button opens
 * it large and walks its pages the way a shopper meets them: Back, Next, any
 * page by its name, or by itself. The popup in it is the real one, so the
 * owner can also play it; a sign-up there is simulated and nothing is sent.
 */

/** How long each page shows while the steps play by themselves. */
export const playMs = 2500

type Popup = {
  name: string
  /** The popup's preview document, whole or slim. */
  document: string
  /** The code its last page shows, when it shows one. */
  code?: string | null
  /** The store's name, on the plain store page behind it. */
  store?: string
}

export function SeeSteps({
  className,
  children,
  look = 'pill',
  ...popup
}: Popup & {
  className?: string
  /** What is pressed instead of the words (a picture). */
  children?: ReactNode
  /** `pill` lies on a picture, `plain` stands in a row of controls. */
  look?: 'pill' | 'plain' | 'picture'
}) {
  const [open, setOpen] = useState(false)
  if (!popup.document) return children
  return (
    <>
      <button
        type="button"
        className={cn(styles[look], className)}
        aria-label={`See the steps: ${popup.name}`}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {children}
        <span className={styles.words}>
          <Play size={14} aria-hidden="true" />
          {look === 'picture' ? null : 'See the steps'}
        </span>
      </button>
      {/* Outside the card or row it was opened from, so none of their styles
          or presses reach it. */}
      {open
        ? createPortal(
            <StepsWindow {...popup} onClose={() => setOpen(false)} />,
            window.document.body
          )
        : null}
    </>
  )
}

function StepsWindow({
  name,
  document,
  code = null,
  store = 'Your store',
  onClose
}: Popup & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current
    el?.showModal()
    return () => el?.close()
  }, [])
  const whole = useMemo(() => fullDocument(document), [document])
  const steps = useMemo(() => documentSteps(whole), [whole])
  const [chosen, setStep] = useState<PopupStep>(steps[0]!)
  const step = steps.includes(chosen) ? chosen : steps[0]!
  const [playing, setPlaying] = useState(false)
  // A new round loads the popup again: a played game is fresh once more.
  const [round, setRound] = useState(0)
  const [device, setDevice] = useState<'desktop' | 'mobile'>(() =>
    window.innerWidth < 700 ? 'mobile' : 'desktop'
  )
  const at = steps.indexOf(step)
  const next = steps[at + 1]
  const go = (to: PopupStep) => {
    setPlaying(false)
    if (to === 'game' && step !== 'game') setRound(round + 1)
    setStep(to)
  }
  const again = () => {
    setRound(round + 1)
    setStep(steps[0]!)
  }
  useEffect(() => {
    if (!playing) return
    const timer = window.setTimeout(() => {
      if (next) setStep(next)
      else setPlaying(false)
    }, playMs)
    return () => window.clearTimeout(timer)
  }, [playing, next])
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight' && next) go(next)
    else if (e.key === 'ArrowLeft' && at > 0) go(steps[at - 1]!)
    else return
    e.preventDefault()
  }
  return (
    <dialog
      ref={dialog}
      className={grosRoot(styles.window)}
      aria-label={`The steps of ${name}`}
      // Closed by the browser itself; not by a window that is open again.
      onClose={(e) => {
        if (!e.currentTarget.open) onClose()
      }}
      onKeyDown={onKeyDown}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div className={styles.top}>
        <div>
          <h2>{name}</h2>
          <p>What a shopper sees. Try it yourself: nothing is sent.</p>
        </div>
        <div className={styles.tools}>
          <button
            type="button"
            className={styles.play}
            onClick={() => {
              if (playing) return setPlaying(false)
              again()
              setPlaying(true)
            }}
          >
            {playing ? (
              <Pause size={16} aria-hidden="true" />
            ) : (
              <Play size={16} aria-hidden="true" />
            )}
            {playing ? 'Stop' : 'Play it'}
          </button>
          <button
            type="button"
            className={styles.close}
            aria-label="Close the steps"
            onClick={onClose}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className={styles.stage}>
        <PreviewFrame
          key={round}
          fit
          fill
          store={store}
          document={whole}
          code={code}
          title={`${name}, step by step`}
          initialDevice={device}
          onDeviceChange={setDevice}
          previewStep={step}
          onStepChange={(s) => {
            if (isPopupStep(s)) setStep(s)
          }}
          onEvent={(type, data) => {
            // Escape pressed inside the popup's own frame.
            if (type === 'close' && data.reason === 'escape') onClose()
          }}
        />
      </div>
      <div className={styles.foot}>
        <button
          type="button"
          className={styles.back}
          disabled={at === 0}
          onClick={() => go(steps[at - 1]!)}
        >
          <ArrowLeft size={18} aria-hidden="true" />
          Back
        </button>
        <ol aria-label="Steps">
          {steps.map((s, i) => (
            <li key={s}>
              <button
                type="button"
                aria-current={s === step ? 'step' : undefined}
                data-done={i < at}
                onClick={() => go(s)}
              >
                <span aria-hidden="true">{i + 1}</span>
                {stepLabel(s, !!code)}
              </button>
            </li>
          ))}
        </ol>
        <button
          type="button"
          autoFocus
          className={styles.next}
          onClick={() => {
            if (next) return go(next)
            setPlaying(false)
            again()
          }}
        >
          {next ? (
            <>
              Next
              <ArrowRight size={18} aria-hidden="true" />
            </>
          ) : (
            <>
              <RotateCcw size={16} aria-hidden="true" />
              Start again
            </>
          )}
        </button>
      </div>
    </dialog>
  )
}
