'use client'

import type { Route } from 'next'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition
} from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Check, CircleAlert, Info, Pause, Play } from 'lucide-react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { Button, ButtonLink } from '@/components/gros/button'
import {
  checkInstall,
  choosePopupPhoto,
  goLivePopup,
  reportPhotoShapes,
  makeWelcomeEmail,
  setBrandPopupStatus,
  turnOnWelcomeEmail,
  type GoLiveAnswer
} from './actions'
import { Answer } from './controls'
import { canGoLive, type ReadyItem } from './ready'
import type { ReadyStep, ReadyView } from './ready-model'
import { frameSandbox } from './render'
import styles from './ready.module.css'
import {
  isSvg,
  naturalSize,
  shapeCopy,
  shapeFromPixels,
  shapeSampleSide,
  tooSmall,
  type ShapeAnswer
} from './photo-shape'

/**
 * POP-AUTO-101: "Ready to go live". The popup GROS set up, playing through
 * its steps on a desktop and a phone, the checklist of what GROS set up
 * (each with a plain value, and one fix for anything that is not ready),
 * one Go live button and the promise that GROS keeps improving it.
 */

/** What the owner is told about self-optimizing (owner decision 3). */
export const optimizingWords =
  'GROS keeps improving this popup. It tests small changes — headline, photo, button, timing — and keeps whatever gets more sign-ups. You don’t need to do anything. Your offer, list and consent never change without you.'

const stepWords: Record<ReadyStep, string> = {
  teaser: 'Teaser',
  game: 'Game',
  ask: 'Questions',
  signup: 'Sign-up',
  success: 'Check your inbox'
}

/** How long each step shows while the preview plays. */
export const stepMs = 3500

/** The two sizes the popup is shown and measured at. */
export const devices = {
  desktop: { w: 1440, h: 900 },
  phone: { w: 375, h: 667 }
} as const
type Device = keyof typeof devices

export type FitResult = 'checking' | 'ok' | { failed: Device[] }

const isFrameMessage = (
  data: unknown
): data is { gros: 'popup'; v: 1; type: string; step?: string; ok?: boolean } =>
  !!data &&
  typeof data === 'object' &&
  (data as { gros?: unknown }).gros === 'popup' &&
  (data as { v?: unknown }).v === 1 &&
  typeof (data as { type?: unknown }).type === 'string'

const reducedMotion = '(prefers-reduced-motion: reduce)'
function subscribeReducedMotion(change: () => void) {
  const query = window.matchMedia?.(reducedMotion)
  query?.addEventListener?.('change', change)
  return () => query?.removeEventListener?.('change', change)
}

const post = (frame: HTMLIFrameElement | null, message: object) =>
  frame?.contentWindow?.postMessage({ gros: 'popup', v: 1, ...message }, '*')

export function ReadyScreen({ view }: { view: ReadyView }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [answer, setAnswer] = useState<GoLiveAnswer>({})
  const [replace, setReplace] = useState<{
    ids: string[]
    names: string[]
  } | null>(null)
  // GROS could not make a sign-up list: the owner picks one of his own.
  const [pickList, setPickList] = useState<{ id: string; name: string }[]>([])
  const [listId, setListId] = useState('')
  const [fit, setFit] = useState<FitResult>('checking')
  const items: ReadyItem[] = view.items.map((item) =>
    item.id !== 'fits'
      ? item
      : fit === 'checking'
        ? item
        : fit === 'ok'
          ? { ...item, value: 'Checked at 1440×900 and 375×667', state: 'ok' }
          : {
              ...item,
              value: `Some words do not fit on ${fit.failed.join(' and ')}`,
              state: 'fix',
              fix: {
                label: 'Shorten the words',
                href: `/popups/${view.popup.id}` as Route
              }
            }
  )
  const { status } = view.popup
  const live = status === 'published'
  const changed =
    live &&
    view.popup.publishedRevision != null &&
    view.popup.revision > view.popup.publishedRevision
  // Go live waits for every fix and for the measured fit at both sizes.
  const ready = canGoLive(items) && fit === 'ok'
  const goLive = (replacing: string[] | null, list?: string) =>
    start(async () => {
      setAnswer({})
      const result = await goLivePopup({
        id: view.popup.id,
        expected: view.popup.revision,
        fit: 'ok',
        ...(replacing ? { replace: replacing } : {}),
        ...(list ? { listId: list } : {})
      })
      if (result.replace) {
        setReplace(result.replace)
        return
      }
      setReplace(null)
      setAnswer(result)
      if (result.pickList?.length) {
        setPickList(result.pickList)
        setListId(result.pickList[0]!.id)
      }
      if (result.live) {
        setPickList([])
        router.refresh()
      }
    })
  const turnOn = () =>
    start(async () => {
      const result = await turnOnWelcomeEmail(view.popup.id)
      setAnswer(result)
      if (!result.error) router.refresh()
    })
  const makeWelcome = () =>
    start(async () => {
      const result = await makeWelcomeEmail(view.popup.id)
      setAnswer(result)
      if (!result.error) router.refresh()
    })
  const pause = () =>
    start(async () => {
      const result = await setBrandPopupStatus(view.popup.id, 'pause')
      setAnswer(result)
      if (!result.error) router.refresh()
    })
  const installed = !!view.install.seenAt
  const title = live
    ? changed
      ? 'Live · your changes are ready to go live'
      : installed
        ? 'Live on your store'
        : 'Live · add one line to your store'
    : status === 'paused'
      ? 'Paused'
      : 'Ready to go live'
  return (
    <div className={styles.screen}>
      <div className={styles.top}>
        <Link
          href="/popups"
          aria-label="Back to popups"
          className={styles.back}
        >
          <ArrowLeft size={19} />
        </Link>
        <div className={styles.titles}>
          <h1>{title}</h1>
          <p>{view.popup.name}</p>
        </div>
      </div>
      <div className={styles.layout}>
        <section aria-label="Popup preview" className={styles.stage}>
          <AutoPreview view={view} />
          <FitCheck view={view} onResult={setFit} />
        </section>
        <aside className={styles.side} aria-label="Go live">
          {view.alerts.length ? (
            <section aria-labelledby="alerts-title" className={styles.alerts}>
              <h2 id="alerts-title">Needs your attention</h2>
              <ul>
                {view.alerts.map((a) => (
                  <li key={a.kind}>
                    <CircleAlert size={16} aria-hidden="true" />
                    {a.message}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <ul aria-label="What GROS set up" className={styles.checklist}>
            {items.map((item) => (
              <li key={item.id} data-state={item.state}>
                <span className={styles.mark} aria-hidden="true">
                  {item.state === 'ok' ? (
                    <Check size={16} />
                  ) : item.state === 'fix' ? (
                    <CircleAlert size={16} />
                  ) : (
                    <Info size={16} />
                  )}
                </span>
                <span className={styles.item}>
                  <span className={styles.label}>
                    {item.label}
                    <span className="sr-only">
                      {item.state === 'ok'
                        ? ' (done)'
                        : item.state === 'fix'
                          ? ' (needs you)'
                          : item.state === 'checking'
                            ? ' (checking)'
                            : ''}
                    </span>
                  </span>
                  <span className={styles.value}>{item.value}</span>
                  {item.fix && view.canEdit ? (
                    <Link href={item.fix.href} className={styles.fix}>
                      {item.fix.label}
                    </Link>
                  ) : null}
                  {item.action === 'turn_on_welcome' && view.canEdit ? (
                    <span className={styles.value}>
                      Once on, it goes to everyone added to this list in
                      Klaviyo, not only popup sign-ups.
                    </span>
                  ) : null}
                  {item.action === 'turn_on_welcome' && view.isOwner ? (
                    <Button
                      size="row"
                      kind="outline"
                      className={styles.itemAction}
                      label={pending ? 'Turning on…' : 'Turn on'}
                      aria-label="Turn on the welcome email"
                      disabled={pending}
                      onClick={turnOn}
                    />
                  ) : item.action === 'turn_on_welcome' && view.canEdit ? (
                    <span className={styles.value}>
                      The workspace owner turns it on.
                    </span>
                  ) : null}
                  {item.action === 'make_welcome' && view.canEdit ? (
                    <Button
                      size="row"
                      kind="outline"
                      className={styles.itemAction}
                      label={pending ? 'Making it…' : 'Make the welcome email'}
                      disabled={pending}
                      onClick={makeWelcome}
                    />
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
          <Answer error={answer.error} message={answer.message} />
          {pickList.length && view.canEdit ? (
            <label className={styles.pickList}>
              <span>Sign-ups go to</span>
              <select
                value={listId}
                disabled={pending}
                onChange={(e) => setListId(e.target.value)}
              >
                {pickList.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {view.canEdit ? <ChangePhoto view={view} /> : null}
          {view.canEdit && view.photo.probe.length ? (
            <PhotoProbe urls={view.photo.probe} />
          ) : null}
          {live && view.install.snippet ? <Install view={view} /> : null}
          {view.canEdit ? (
            <div className={styles.actions}>
              {!live || changed ? (
                <Button
                  size="focus"
                  label={
                    pending
                      ? 'Going live…'
                      : changed
                        ? 'Update live popup'
                        : 'Go live'
                  }
                  disabled={pending || !ready || status === 'archived'}
                  onClick={() => goLive(null, listId || undefined)}
                />
              ) : null}
              {live ? (
                <Button
                  kind="outline"
                  size="row"
                  label="Pause"
                  disabled={pending}
                  onClick={pause}
                />
              ) : null}
              <ButtonLink
                kind="quiet"
                size="row"
                href={`/popups/${view.popup.id}` as Route}
                label="Change something"
              />
            </div>
          ) : (
            <p className={styles.note}>View only</p>
          )}
          {!canGoLive(items) && view.canEdit ? (
            <p className={styles.note}>
              Fix the items marked above to go live.
            </p>
          ) : canGoLive(items) && fit === 'checking' && view.canEdit ? (
            <p className={styles.note}>
              Checking that it fits desktop and phone…
            </p>
          ) : null}
          <p className={styles.optimizing}>{optimizingWords}</p>
          <Improvements view={view} />
        </aside>
      </div>
      {replace !== null ? (
        <ReplaceDialog
          names={replace.names}
          pending={pending}
          onReplace={() => goLive(replace.ids, listId || undefined)}
          onCancel={() => setReplace(null)}
        />
      ) : null}
    </div>
  )
}

/**
 * POP-AUTO-103: what GROS is testing now and what it learned, newest
 * first: a kept change with its lift, a tried one that did not beat the
 * live version, or one stopped early.
 */
function Improvements({ view }: { view: ReadyView }) {
  const { testing, lift, history } = view.optimizing
  if (!testing && !lift && !history.length) return null
  return (
    <section aria-labelledby="improvements-title" className={styles.history}>
      <h2 id="improvements-title">How GROS is improving it</h2>
      {lift ? <p className={styles.lift}>{lift}</p> : null}
      {testing ? <p>{testing}</p> : null}
      {history.length ? (
        <ul>
          {history.map((h) => (
            <li key={`${h.endedAt}-${h.summary}`}>
              {h.status === 'won'
                ? `Kept · ${h.summary}${h.lift != null && h.lift > 0 ? ` (+${Math.round(h.lift * 100)}% sign-ups)` : ''}`
                : h.status === 'lost'
                  ? `Tried · ${h.summary}. Your version did better.`
                  : `Stopped · ${h.summary}. ${h.reason}`}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}

/** Copies text; says so, or says to copy it by hand. */
function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState<'copied' | 'failed' | null>(null)
  return (
    <Button
      kind="outline"
      size="row"
      label={
        done === 'copied'
          ? 'Copied'
          : done === 'failed'
            ? 'Select and copy it'
            : label
      }
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setDone('copied')
        } catch {
          setDone('failed')
        }
      }}
    />
  )
}

/** How often "Waiting for your store…" asks whether the line is in. */
export const installPollMs = 5000

/**
 * POP-AUTO-102: the first go-live for a store. The one line to add (with
 * plain Shopify steps, or instructions to send to whoever runs the store),
 * then "Waiting for your store…" until the store's website loads it, then
 * "Live ✓". The line names the store, so later popups need nothing more.
 */
function Install({ view }: { view: ReadyView }) {
  const router = useRouter()
  const [seen, setSeen] = useState<{ origin: string | null } | null>(
    view.install.seenAt ? { origin: view.install.origin } : null
  )
  useEffect(() => {
    if (seen) return
    let active = true
    const timer = window.setInterval(async () => {
      const result = await checkInstall(view.popup.id).catch(() => null)
      if (!active || !result?.seen) return
      setSeen({ origin: result.origin ?? null })
      window.clearInterval(timer)
      router.refresh()
    }, installPollMs)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [seen, view.popup.id, router])
  if (seen)
    return (
      <p className={styles.installed} role="status">
        <Check size={16} aria-hidden="true" /> Live
        {seen.origin ? ` on ${seen.origin.replace(/^https?:\/\//, '')}` : ''}
      </p>
    )
  return (
    <section className={styles.install} aria-labelledby="install-title">
      <h2 id="install-title">Add this one line to your store</h2>
      <code className={styles.snippet}>{view.install.snippet}</code>
      {view.canEdit ? (
        <div className={styles.actions}>
          <CopyButton text={view.install.snippet!} label="Copy the line" />
          {view.install.message ? (
            <CopyButton
              text={view.install.message}
              label="Send these instructions"
            />
          ) : null}
        </div>
      ) : null}
      <ol className={styles.steps}>
        {view.install.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <p className={styles.waiting} role="status">
        Waiting for your store…
      </p>
    </section>
  )
}

function ReplaceDialog({
  names,
  pending,
  onReplace,
  onCancel
}: {
  names: string[]
  pending: boolean
  onReplace: () => void
  onCancel: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby="replace-popup-title"
      onCancel={(e) => {
        e.preventDefault()
        if (!pending) onCancel()
      }}
    >
      <h2 id="replace-popup-title">Replace your current popup?</h2>
      <p>
        {names.map((n) => `“${n}”`).join(', ')}{' '}
        {names.length > 1 ? 'are' : 'is'} live on your store now. Your store
        shows one popup at a time, so going live with this one pauses{' '}
        {names.length > 1 ? 'them' : 'it'}.
      </p>
      <div className={styles.dialogActions}>
        <Button
          size="row"
          label={pending ? 'Going live…' : 'Replace and go live'}
          disabled={pending}
          onClick={onReplace}
        />
        <Button
          kind="quiet"
          size="row"
          label="Cancel"
          disabled={pending}
          onClick={onCancel}
        />
      </div>
    </dialog>
  )
}

/** A frame scaled to fit `width`, at a device's real size. */
function ScaledFrame({
  device,
  width,
  document,
  title,
  frameRef,
  teaser,
  showTeaser
}: {
  device: Device
  width: number
  document: string
  title: string
  frameRef: (node: HTMLIFrameElement | null) => void
  teaser: ReadyView['teaser']
  showTeaser: boolean
}) {
  const size = devices[device]
  const scale = width / size.w
  return (
    <div
      className={styles.device}
      data-device={device}
      style={{ width, height: size.h * scale }}
    >
      <div
        className={styles.deviceInner}
        style={{ width: size.w, height: size.h, transform: `scale(${scale})` }}
      >
        <iframe
          ref={frameRef}
          title={title}
          sandbox={frameSandbox}
          referrerPolicy="no-referrer"
          srcDoc={document}
          tabIndex={-1}
          className={styles.frame}
        />
        {showTeaser && teaser ? (
          <div className={styles.teaserPage} aria-hidden="true">
            <span
              className={styles.teaser}
              data-position={teaser.position}
              style={{
                background: teaser.primary,
                color: teaser.onPrimary,
                borderRadius: teaser.shape === 'rectangle' ? 4 : 999
              }}
            >
              {teaser.label}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  )
}

/**
 * The popup on a desktop and a phone, playing through its steps by itself
 * (teaser → game or questions → sign-up → check your inbox). It starts
 * paused for visitors who ask for reduced motion, and it can be paused or
 * moved to any step. Preview only: nothing is sent.
 */
export function AutoPreview({ view }: { view: ReadyView }) {
  const { steps } = view
  const [index, setIndex] = useState(0)
  const reduce = useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia?.(reducedMotion).matches ?? false,
    () => true
  )
  // Plays by itself, unless the visitor asks for reduced motion.
  const [chosen, setPlaying] = useState<boolean | null>(null)
  const playing = chosen ?? !reduce
  const frames = useRef<Record<Device, HTMLIFrameElement | null>>({
    desktop: null,
    phone: null
  })
  const room = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const step = steps[Math.min(index, steps.length - 1)]!
  const stepRef = useRef(step)
  useEffect(() => {
    if (!room.current) return
    const el = room.current
    const measure = () => setWidth(el.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!playing || steps.length < 2) return
    const timer = window.setTimeout(
      () => setIndex((i) => (i + 1) % steps.length),
      stepMs
    )
    return () => window.clearTimeout(timer)
  }, [playing, index, steps.length])
  const show = useCallback(
    (to: ReadyStep) => {
      if (to === 'teaser') return
      for (const frame of Object.values(frames.current))
        post(frame, { type: 'preview_step', step: to, code: view.code })
    },
    [view.code]
  )
  useEffect(() => {
    stepRef.current = step
    show(step)
  }, [step, show])
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const own = Object.values(frames.current).some(
        (f) => f && event.source === f.contentWindow
      )
      if (!own || !isFrameMessage(event.data)) return
      if (event.data.type === 'ready') show(stepRef.current)
    }
    window.addEventListener('message', onMessage)
    for (const frame of Object.values(frames.current))
      post(frame, { type: 'preview_ready' })
    return () => window.removeEventListener('message', onMessage)
  }, [show])
  // Desktop takes the room left beside the phone.
  const phoneWidth = Math.min(220, Math.max(150, width * 0.24))
  const desktopWidth = Math.max(0, width - phoneWidth - 24)
  return (
    <div className={styles.preview}>
      <div ref={room} className={styles.devices}>
        {width > 0 ? (
          <>
            <ScaledFrame
              device="desktop"
              width={desktopWidth}
              document={view.document}
              title={`${view.popup.name} on a desktop`}
              frameRef={(n) => {
                frames.current.desktop = n
              }}
              teaser={view.teaser}
              showTeaser={step === 'teaser'}
            />
            <ScaledFrame
              device="phone"
              width={phoneWidth}
              document={view.document}
              title={`${view.popup.name} on a phone`}
              frameRef={(n) => {
                frames.current.phone = n
              }}
              teaser={view.teaser}
              showTeaser={step === 'teaser'}
            />
          </>
        ) : null}
      </div>
      <div className={styles.player}>
        <button
          type="button"
          className={styles.play}
          aria-label={playing ? 'Pause the preview' : 'Play the preview'}
          onClick={() => setPlaying(!playing)}
        >
          {playing ? <Pause size={15} /> : <Play size={15} />}
        </button>
        <div
          role="group"
          aria-label="Visitor steps"
          className={styles.stepButtons}
        >
          {steps.map((s, i) => (
            <button
              key={s}
              type="button"
              aria-pressed={s === step}
              onClick={() => {
                setPlaying(false)
                setIndex(i)
              }}
            >
              {s === 'success' && view.code ? 'Your code' : stepWords[s]}
            </button>
          ))}
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {playing
          ? ''
          : `Showing: ${step === 'success' && view.code ? 'Your code' : stepWords[step]}`}
      </p>
    </div>
  )
}

/**
 * "Fits desktop and phone": the popup at 1440×900 and 375×667 in two
 * frames nobody sees, taken through every step; each step reports whether
 * it fits its box (the runtime's own fit). Ok once both sizes have
 * reported and every step fits.
 */
export function FitCheck({
  view,
  onResult,
  settleMs = 1500
}: {
  view: ReadyView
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
    const report = () => {
      if (!settled.current.desktop || !settled.current.phone) return
      // A size that never reported stays "checking" (it never blocks).
      if (fits.current.desktop.size === 0 || fits.current.phone.size === 0)
        return
      const failed = (['desktop', 'phone'] as const).filter((d) =>
        [...fits.current[d].values()].some((ok) => !ok)
      )
      onResultRef.current(failed.length ? { failed } : 'ok')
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
    <div className={styles.measure} aria-hidden="true">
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

/**
 * POP-IMG-101: "Change photo": the popup's picture and the best other ones
 * (one tap each), or a pasted public image link. No chat needed.
 */
export function ChangePhoto({ view }: { view: ReadyView }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [answer, setAnswer] = useState<{ error?: string; message?: string }>({})
  const [link, setLink] = useState('')
  const { current, checked, alternatives } = view.photo
  const pick = (url: string) =>
    start(async () => {
      const result = await choosePopupPhoto({
        id: view.popup.id,
        expected: view.popup.revision,
        url
      })
      setAnswer(result)
      if (!result.error) {
        setLink('')
        router.refresh()
      }
    })
  return (
    <section className={styles.photo} aria-labelledby="photo-title">
      <h2 id="photo-title">Change photo</h2>
      {current ? (
        <p className={styles.photoNow}>
          {/* eslint-disable-next-line @next/next/no-img-element -- the store's own photo */}
          <img src={current} alt="The popup’s photo now" />
          <span>
            {checked
              ? 'Now in your popup'
              : view.photo.visionReady
                ? 'Now in your popup, shown whole until GROS has checked it for words'
                : view.photo.visionPractice
                  ? 'Now in your popup, shown whole. Only a practice check runs here: no AI is connected.'
                  : 'Now in your popup, shown whole. Photos are checked by AI once it’s connected.'}
          </span>
        </p>
      ) : (
        <p className={styles.note}>No photo yet.</p>
      )}
      {alternatives.length ? (
        <ul className={styles.photoChoices} aria-label="Other photos">
          {alternatives.map((a, i) => (
            <li key={a.url}>
              <button
                type="button"
                disabled={pending}
                onClick={() => pick(a.url)}
                aria-label={`Use photo ${i + 1}${a.checked ? '' : ' (not checked yet)'}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- the store's own photo */}
                <img src={a.url} alt="" loading="lazy" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <form
        className={styles.photoLink}
        onSubmit={(e) => {
          e.preventDefault()
          if (link.trim()) pick(link.trim())
        }}
      >
        <label htmlFor="photo-link">Or paste an image link</label>
        <input
          id="photo-link"
          type="url"
          inputMode="url"
          placeholder="https://…"
          value={link}
          disabled={pending}
          onChange={(e) => setLink(e.target.value)}
        />
        <Button
          type="submit"
          kind="outline"
          size="row"
          label={pending ? 'Changing…' : 'Use this link'}
          disabled={pending || !link.trim()}
        />
      </form>
      <Answer error={answer.error} message={answer.message} />
    </section>
  )
}

/**
 * POP-IMG-102: measures, in the browser, the shape of pictures the server
 * could not tell apart (a real photo or an icon): its own size, SVG, and
 * how flat it is (64 × 64 sample). Pictures whose host does not allow
 * reading their pixels are skipped. The answers go to the server, and the
 * page reloads once so GROS can use (or drop) them.
 */
export function PhotoProbe({ urls }: { urls: string[] }) {
  const router = useRouter()
  const key = urls.join('|')
  useEffect(() => {
    let stop = false
    const measure = (url: string) =>
      new Promise<(ShapeAnswer & { url: string }) | null>((resolve) => {
        if (isSvg(url)) return resolve({ url, shape: 'icon', reason: 'svg' })
        const img = new Image()
        img.crossOrigin = 'anonymous'
        img.decoding = 'async'
        const timer = setTimeout(() => resolve(null), 8000)
        img.onerror = () => {
          clearTimeout(timer)
          resolve(null)
        }
        // The original (never a copy the store shrank), 512 pixels wide.
        const copy = shapeCopy(url)
        img.onload = () => {
          clearTimeout(timer)
          const width = img.naturalWidth,
            height = img.naturalHeight
          if (
            naturalSize(copy.url, copy.resizedTo, width) &&
            tooSmall(width, height)
          )
            return resolve({
              url,
              shape: 'icon',
              reason: 'small',
              width,
              height
            })
          try {
            // Nearest pixel, no smoothing: a flat ink keeps its colour.
            const columns = Math.max(1, Math.min(width, shapeSampleSide))
            const rows = Math.max(1, Math.min(height, shapeSampleSide))
            const canvas = document.createElement('canvas')
            canvas.width = columns
            canvas.height = rows
            const ctx = canvas.getContext('2d')
            if (!ctx) return resolve(null)
            ctx.imageSmoothingEnabled = false
            ctx.drawImage(img, 0, 0, columns, rows)
            const px = ctx.getImageData(0, 0, columns, rows).data
            resolve({ url, ...shapeFromPixels(px, columns), width, height })
          } catch {
            // The host does not allow reading the pixels: left unknown.
            resolve(null)
          }
        }
        img.src = copy.url
      })
    void Promise.all(urls.slice(0, 12).map(measure)).then(async (all) => {
      const shapes = all.filter(
        (a): a is ShapeAnswer & { url: string; shape: 'photo' | 'icon' } =>
          !!a && !!a.shape
      )
      if (stop || !shapes.length) return
      const result = await reportPhotoShapes(
        shapes.map((a) => ({
          url: a.url,
          shape: a.shape,
          reason: a.reason,
          ...(a.width ? { width: a.width } : {}),
          ...(a.height ? { height: a.height } : {})
        }))
      ).catch(() => ({ error: 'failed' }))
      if (!stop && !('error' in result && result.error)) router.refresh()
    })
    return () => {
      stop = true
    }
    // The list of addresses, not its array identity, decides a new look.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return null
}
