'use client'
import { usePressed } from '@/components/ui/use-pressed'
import { useEffect, useState } from 'react'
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
export function CampaignModeControl() {
  const [confirmAuto, setConfirmAuto] = useState(false)
  const [modeRead, setModeRead] = useState(0)
  const [mode, setMode] = useState<Mode | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const working = usePressed(busy)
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
  async function choose(value: Mode['mode']) {
    if (!mode || busy || value === mode.mode) return
    if (value === 'autopilot' && !confirmAuto) {
      setConfirmAuto(true)
      return
    }
    setConfirmAuto(false)
    setBusy(true)
    setError('')
    try {
      const r = await call<{ mode: Mode }>({
        op: 'setMode',
        mode: value,
        revision: mode.revision,
        confirmed: true
      })
      setMode(r.mode)
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'The mode could not be changed.'
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="campaign-mode" aria-label="Campaign mode">
      <div className="campaign-mode-toggle" role="group" aria-label="Mode">
        {(['autopilot', 'manual', 'paused'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={mode?.mode === value}
            disabled={!mode || busy}
            {...working(value)}
            onClick={() => void choose(value)}
          >
            {value === 'paused'
              ? 'Paused'
              : value === 'autopilot'
                ? 'Autopilot'
                : 'Manual'}
          </button>
        ))}
      </div>
      {confirmAuto ? (
        <div
          className="campaign-mode-confirmation"
          role="group"
          aria-label="Confirm autopilot"
        >
          <p>
            Enable automatic scheduling for your completed campaigns? GROS will
            schedule saved drafts when the current delivery checks pass.
          </p>
          <button
            type="button"
            className="campaign-button"
            disabled={busy}
            {...working('autopilot')}
            onClick={() => void choose('autopilot')}
          >
            Enable autopilot
          </button>
          <button
            type="button"
            className="campaign-text-button"
            onClick={() => setConfirmAuto(false)}
          >
            Keep current mode
          </button>
        </div>
      ) : null}
      {mode?.mode === 'autopilot' ? (
        <p role="status" className="sr-only">
          Autopilot schedules your completed campaigns after the current
          audience, offer and delivery checks pass.
        </p>
      ) : mode?.mode === 'paused' ? (
        <p role="status" className="sr-only">
          New campaign work is paused. Confirmed schedules are being returned to
          draft; interrupted provider requests still need confirmation.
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
