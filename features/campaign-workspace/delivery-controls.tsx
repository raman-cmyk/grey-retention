'use client'
import { usePathname, useRouter } from 'next/navigation'
import { usePressed } from '@/components/ui/use-pressed'
import { useEffect, useRef, useState } from 'react'
import {
  ModeWindow,
  ringSpot,
  type CampaignMode,
  type Spot
} from './mode-windows/mode-windows'
async function call<T>(input: unknown): Promise<T> {
  const r = await fetch('/api/v1/campaign-delivery', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
    cache: 'no-store'
  })
  const answer = await r.json().catch(() => null)
  if (!r.ok || !answer || answer.error)
    throw new Error(answer?.error ?? 'Campaign delivery is unavailable.')
  return answer
}
type Mode = { mode: 'manual' | 'autopilot' | 'paused'; revision: number }
/** The ring covers the screen by then, so the page change is not seen. */
const COVERED = 430
export function CampaignModeControl() {
  const router = useRouter()
  const home = usePathname() === '/home'
  const [asked, setAsked] = useState<{ mode: CampaignMode; from: Spot } | null>(
    null
  )
  const [leaving, setLeaving] = useState<Spot | null>(null)
  const [modeRead, setModeRead] = useState(0)
  const [mode, setMode] = useState<Mode | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [saveError, setSaveError] = useState('')
  const here = useRef(true)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
      timers.current.forEach(clearTimeout)
    }
  }, [])
  useEffect(() => {
    let live = true
    call<{ mode: Mode }>({ op: 'mode' })
      .then((r) => {
        if (live) {
          setMode(r.mode)
          setError('')
        }
      })
      .catch(() => {
        if (live) setError('Campaign mode could not be read.')
      })
    return () => {
      live = false
    }
  }, [modeRead])
  function close() {
    setAsked(null)
    setLeaving(null)
  }
  /** Home reads the mode itself, so it never shows an older copy. */
  function goHome() {
    if (!home) router.push('/home')
    router.refresh()
  }
  /** Autopilot goes on in the GROS chat on Home. */
  function openAutopilot() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setAsked(null)
      goHome()
      return
    }
    setLeaving(ringSpot())
    timers.current = [
      setTimeout(goHome, COVERED),
      // On Home itself nothing replaces this window, so it leaves by itself.
      setTimeout(() => {
        if (home) close()
      }, COVERED + 500),
      // A page that does not come never leaves him behind a covered screen.
      setTimeout(close, 12_000)
    ]
  }
  async function confirm() {
    if (!mode || !asked || busy || leaving) return
    if (asked.mode === mode.mode) {
      // On Home the Autopilot chat is already in front of him.
      if (asked.mode === 'autopilot' && !home) openAutopilot()
      else close()
      return
    }
    setBusy(true)
    setSaveError('')
    try {
      const r = await call<{ mode: Mode }>({
        op: 'setMode',
        mode: asked.mode,
        revision: mode.revision,
        confirmed: true
      })
      // He left the page while it was saved: he is not pulled back.
      if (!here.current) return
      setMode(r.mode)
      if (asked.mode === 'autopilot') openAutopilot()
      else {
        close()
        router.refresh()
      }
    } catch (e) {
      setSaveError(
        e instanceof Error ? e.message : 'The mode could not be changed.'
      )
      // It may have changed in another window: the next click uses what is true.
      const now = await call<{ mode: Mode }>({ op: 'mode' }).catch(() => null)
      if (now) setMode(now.mode)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="campaign-mode" aria-label="Campaign mode">
      <div className="campaign-mode-toggle" role="group" aria-label="Mode">
        {(['autopilot', 'manual'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={mode?.mode === value}
            aria-haspopup="dialog"
            disabled={!mode}
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect()
              setSaveError('')
              if (value === 'autopilot') router.prefetch('/home')
              setAsked({
                mode: value,
                from: {
                  x: box.left + box.width / 2,
                  y: box.top + box.height / 2
                }
              })
            }}
          >
            {value === 'autopilot' ? 'Autopilot' : 'Manual'}
          </button>
        ))}
      </div>
      {asked && mode ? (
        <ModeWindow
          key={asked.mode}
          mode={asked.mode}
          current={mode.mode}
          from={asked.from}
          home={home}
          busy={busy}
          error={saveError}
          leaving={leaving}
          onConfirm={() => void confirm()}
          onClose={close}
        />
      ) : null}
      {mode?.mode === 'autopilot' ? (
        <p role="status" className="sr-only">
          Autopilot is on.
        </p>
      ) : mode?.mode === 'paused' ? (
        // Only a store stopped before this choice was taken away (CAMP-MOVE-001).
        <p role="status" className="campaign-mode-stopped">
          Your campaigns are stopped. Choose Manual or Autopilot to go on.
        </p>
      ) : null}
      {error ? (
        <div className="campaign-delivery-read-error">
          <p role="alert">{error}</p>
          <button
            className="campaign-text-button"
            type="button"
            onClick={() => setModeRead((r) => r + 1)}
          >
            Refresh mode
          </button>
        </div>
      ) : null}
    </section>
  )
}
type Job = {
  id: string
  revision: number
  intent: 'schedule' | 'pullback'
  state: 'queued' | 'checking' | 'scheduled' | 'ready' | 'blocked' | 'unknown'
  progress: string
  error: string | null
  send_at: string
}
export function BuildDeliveryControl({ build }: { build: string }) {
  return <BuildDeliveryContent key={build} build={build} />
}
function BuildDeliveryContent({ build }: { build: string }) {
  const [loadedBuild, setLoadedBuild] = useState<string | null>(null)
  const [readAttempt, setReadAttempt] = useState(0)
  const [readError, setReadError] = useState('')

  const [date, setDate] = useState(''),
    [time, setTime] = useState(''),
    [timezone, setTimezone] = useState('')
  const [job, setJob] = useState<Job | null>(null),
    [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const working = usePressed(busy)
  useEffect(() => {
    if (busy) return
    let live = true
    let timer: ReturnType<typeof setTimeout>
    let failures = 0
    let pending = false
    async function read() {
      try {
        const r = await call<{
          job: Job | null
          ready: boolean
          date: string
          time: string
          timezone: string
        }>({
          op: 'read',
          build
        })
        if (!live) return
        failures = 0
        setReadError('')
        setLoadedBuild(build)
        setJob(r.job)
        setReady(r.ready)
        setDate((old) => old || r.date)
        setTime((old) => old || r.time)
        setTimezone(r.timezone)
        pending = !!r.job && ['queued', 'checking'].includes(r.job.state)
        if (pending) timer = setTimeout(() => void read(), 3000)
      } catch (e) {
        if (!live) return
        setReadError(
          e instanceof Error ? e.message : 'Delivery status unavailable.'
        )
        if (pending && failures++ < 3)
          timer = setTimeout(() => void read(), 3000 * failures)
      }
    }
    void read()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [build, busy, readAttempt])
  async function change(op: 'schedule' | 'pullback' | 'reconcile') {
    if (busy || readError || (op !== 'schedule' && !job)) return
    setBusy(true)
    setError('')
    try {
      await call(
        op === 'schedule'
          ? { op, build, date, time, confirmed: true }
          : { op, id: job!.id, revision: job!.revision, confirmed: true }
      )
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'The delivery change could not be saved.'
      )
    } finally {
      setBusy(false)
    }
  }
  const retry = readError ? (
    <>
      <p role="alert">{readError}</p>
      <button
        type="button"
        className="campaign-text-button"
        onClick={() => setReadAttempt((value) => value + 1)}
      >
        Retry reading delivery
      </button>
    </>
  ) : null
  if (loadedBuild !== build)
    return (
      <section aria-label="Campaign delivery">
        {retry ?? <p role="status">Reading campaign delivery…</p>}
      </section>
    )
  return (
    <section aria-label="Campaign delivery">
      {retry}
      {job ? <p role="status">{job.progress}</p> : null}
      {job?.error ? <p role="alert">{job.error}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {ready && (!job || ['ready', 'blocked'].includes(job.state)) ? (
        <div className="campaign-setup-fields">
          <label>
            Date
            <input
              type="date"
              className="campaign-input"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <label>
            Time · {timezone}
            <input
              type="time"
              className="campaign-input"
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          </label>
        </div>
      ) : null}
      {ready && (!job || ['ready', 'blocked'].includes(job.state)) ? (
        <button
          type="button"
          className="campaign-button"
          disabled={busy || !!readError || !date || !time}
          {...working('schedule')}
          onClick={() => void change('schedule')}
        >
          Schedule saved campaign
        </button>
      ) : null}
      {job?.state === 'scheduled' ? (
        <button
          type="button"
          className="campaign-text-button"
          disabled={busy || !!readError}
          {...working('pullback')}
          onClick={() => void change('pullback')}
        >
          Pull back to draft
        </button>
      ) : null}
      {job?.state === 'unknown' ? (
        <button
          type="button"
          className="campaign-text-button"
          disabled={busy || !!readError}
          {...working('reconcile')}
          onClick={() => void change('reconcile')}
        >
          Check provider status
        </button>
      ) : null}
    </section>
  )
}
