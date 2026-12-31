'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { Route } from 'next'
import { useRouter } from 'next/navigation'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { Button } from '@/components/gros/button'
import { ChatSplit } from '@/components/ui/chat-split'
import { usePressed } from '@/components/ui/use-pressed'
import { CampaignModeControl } from '@/features/campaign-workspace/delivery-controls'
import { moveCampaignAction } from '@/features/campaign-workspace/move-actions'
import { ReferenceCampaignModal } from '@/features/email-replica/campaign-modal'
import { FixText } from './fix-text'
import type { AutopilotView, DraftView, UpcomingView } from './view'
import './autopilot.css'

const dayLabel = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  })
const answerWords = {
  final: 'Final',
  keep: 'In the strategy',
  gros: 'Left to GROS'
} as const

async function call(input: unknown): Promise<AutopilotView | null> {
  const response = await fetch('/api/v1/autopilot', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
    cache: 'no-store'
  })
  const body = await response.json().catch(() => null)
  if (!response.ok || !body || body.error)
    throw new Error(body?.error ?? 'Autopilot could not be read. Try again.')
  return body.autopilot
}

/**
 * AUTOPILOT-001: the main GROS of a store on Autopilot, at the top of the chat
 * on Home. First the drafts, one at a time; then everything that is coming.
 */
export function AutopilotChat({ view: first }: { view: AutopilotView }) {
  const router = useRouter()
  const [given, setGiven] = useState(first)
  const [view, setView] = useState(first)
  // A page refresh brings a newer view.
  if (given !== first) {
    setGiven(first)
    setView(first)
  }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const working = usePressed(busy)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  // Counts his actions, so an older look never replaces a newer answer.
  const turn = useRef(0)
  const acting = useRef(false)
  const show = useCallback(
    (next: AutopilotView | null) => {
      if (!alive.current) return
      // He switched to Manual, maybe in another window.
      if (next) setView(next)
      else router.refresh()
    },
    [router]
  )
  const { draft, answers } = view
  const current = draft?.id
  const act = async (input: object) => {
    if (acting.current) return
    acting.current = true
    setBusy(true)
    setError('')
    setNote('')
    try {
      show(await call({ ...input, current }))
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : 'Try again.')
    } finally {
      acting.current = false
      turn.current++
      if (alive.current) setBusy(false)
    }
  }
  const refresh = useCallback(async () => {
    const mine = turn.current
    const next = await call({ op: 'read', current }).catch(() => undefined)
    if (next !== undefined && !acting.current && mine === turn.current)
      show(next)
  }, [show, current])
  // Only while GROS works on something, and slower the longer it takes.
  const waits = view.busy || Boolean(note)
  useEffect(() => {
    if (!waits) return
    let wait = 5_000
    let timer: ReturnType<typeof setTimeout>
    const next = () => {
      timer = setTimeout(async () => {
        if (document.visibilityState === 'visible') await refresh()
        wait = Math.min(60_000, wait * 1.3)
        if (alive.current) next()
      }, wait)
    }
    next()
    return () => clearTimeout(timer)
  }, [waits, refresh])

  const open = answers.filter((a) => !a.used)
  const email = draft?.html || draft?.text ? draft : null
  const chat = (
    <div className="autopilot-chat">
      <CampaignModeControl />
      <div className="autopilot-says" aria-live="polite">
        {view.state === 'studying' ? (
          <p>
            I am reading your past campaigns. Then we go through your drafts.
          </p>
        ) : view.state === 'reviewing' ? (
          <>
            {view.study.map((line) => (
              <p key={line}>{line}</p>
            ))}
            {draft ? null : <p>You answered for every draft.</p>}
          </>
        ) : view.study.length ? (
          <details>
            <summary>What your past campaigns showed</summary>
            {view.study.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </details>
        ) : null}
        {view.problem ? <p>{view.problem}</p> : null}
        {view.sendingOff && view.state === 'running' ? (
          <p>
            Sending from GROS to Klaviyo is switched off, so nothing goes out
            yet.
          </p>
        ) : null}
        {note ? <p>{note}</p> : null}
      </div>
      {error ? <p role="alert">{error}</p> : null}

      {draft ? (
        <DraftQuestion
          key={draft.id}
          draft={draft}
          today={view.today}
          waiting={view.waiting}
          busy={busy}
          answer={(choice, wish) =>
            act({
              op: 'answer',
              card: draft.id,
              title: Array.from(draft.title).slice(0, 200).join(''),
              choice,
              ...(wish ? { wish } : {}),
              ...(choice === 'final' && draft.version
                ? { seen: draft.version }
                : {})
            })
          }
          refresh={refresh}
          onReplaced={(text) => {
            setNote(text)
            void refresh()
          }}
        />
      ) : null}

      {view.state === 'reviewing' ? (
        <div className="autopilot-actions">
          <Button
            size="row"
            kind={draft ? 'quiet' : 'main'}
            label={draft ? 'Leave the rest to GROS' : 'Plan the rest'}
            disabled={busy}
            {...working('finish')}
            onClick={() => void act({ op: 'finish' })}
          />
        </div>
      ) : null}

      {view.state === 'running' ? (
        <div className="autopilot-list">
          <h2>Coming campaigns</h2>
          {view.upcoming.length ? (
            <ul>
              {view.upcoming.map((row) => (
                <Upcoming
                  key={row.key}
                  row={row}
                  busy={busy}
                  working={working(row.key)}
                  stop={() =>
                    row.stop &&
                    void act(
                      'item' in row.stop
                        ? { op: 'stop', item: row.stop.item }
                        : {
                            op: 'answer',
                            card: row.stop.card,
                            title: Array.from(row.title).slice(0, 200).join(''),
                            choice: null
                          }
                    )
                  }
                />
              ))}
            </ul>
          ) : (
            <p>I am planning your next campaigns.</p>
          )}
        </div>
      ) : null}

      {open.length ? (
        <details
          className="autopilot-list"
          open={
            view.state === 'reviewing' ||
            open.some((a) => a.problem) ||
            undefined
          }
        >
          <summary>Your answers</summary>
          <ul>
            {open.map((a) => (
              <li key={a.card}>
                <span>
                  <strong>{a.title}</strong>
                  {a.wish ? <small>{a.wish}</small> : null}
                  {a.problem ? (
                    <small className="autopilot-problem">{a.problem}</small>
                  ) : null}
                </span>
                <span>{answerWords[a.answer]}</span>
                <Button
                  kind="quiet"
                  size="row"
                  label="Undo"
                  aria-label={`Undo your answer for ${a.title}`}
                  disabled={busy}
                  {...working(`undo-${a.card}`)}
                  onClick={() =>
                    void act({
                      op: 'answer',
                      card: a.card,
                      title: a.title,
                      choice: null
                    })
                  }
                />
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {view.state === 'running' && view.sent.length ? (
        <div className="autopilot-list">
          <h2>Sent</h2>
          <ul>
            {view.sent.map((s) => (
              <li key={`${s.date}-${s.title}`}>
                <time dateTime={s.date}>{dayLabel(s.date)}</time>
                <span>
                  <strong>{s.title}</strong>
                </span>
                {s.result ? <span>{s.result}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
  // The email he decides about is big on the left, the questions beside it.
  return (
    <section
      className="autopilot"
      aria-label="Autopilot"
      data-draft={email ? '' : undefined}
    >
      <ChatSplit
        chat={chat}
        panelLabel="The email"
        panel={
          email?.html ? (
            <iframe
              key={email.id}
              title={`${email.title} email`}
              srcDoc={email.html}
              sandbox=""
              referrerPolicy="no-referrer"
            />
          ) : email ? (
            <p className="autopilot-text">{email.text}</p>
          ) : null
        }
      />
    </section>
  )
}

function Upcoming({
  row,
  busy,
  working,
  stop
}: {
  row: UpcomingView
  busy: boolean
  working: ReturnType<ReturnType<typeof usePressed>>
  stop: () => void
}) {
  const name = <strong>{row.title}</strong>
  return (
    <li>
      <time dateTime={row.date ?? undefined}>
        {row.date ? dayLabel(row.date) : 'No day yet'}
        {row.time ? <small>{row.time}</small> : null}
      </time>
      <span>
        {row.href ? <Link href={row.href as Route}>{name}</Link> : name}
        {row.why ? <small>{row.why}</small> : null}
        {row.problem ? (
          <small className="autopilot-problem">{row.problem}</small>
        ) : null}
      </span>
      <span>
        {row.format}
        <small>{row.status}</small>
      </span>
      {row.stop ? (
        <Button
          kind="quiet"
          size="row"
          label="Do not send"
          aria-label={`Do not send ${row.title}`}
          disabled={busy}
          {...working}
          onClick={stop}
        />
      ) : null}
    </li>
  )
}

function DraftQuestion({
  draft,
  today,
  waiting,
  busy,
  answer,
  refresh,
  onReplaced
}: {
  draft: DraftView
  today: string
  waiting: number
  busy: boolean
  answer: (choice: 'final' | 'keep' | 'gros', wish?: string) => void
  refresh: () => Promise<void>
  onReplaced: (note: string) => void
}) {
  const [wish, setWish] = useState('')
  // New words he read but did not choose yet.
  const [rewritten, setRewritten] = useState(false)
  const [editing, setEditing] = useState(false)
  const [moving, setMoving] = useState(false)
  const [error, setError] = useState('')
  const working = usePressed(busy)
  const passed = !draft.date || draft.date <= today
  const { setup } = draft
  // A text email is written again right here; a design in its own window.
  const fix = setup && draft.canDelete && !passed ? { ...draft, setup } : null

  async function move(date: string) {
    if (!draft.date || !date || moving) return
    setMoving(true)
    setError('')
    const result = await moveCampaignAction({
      id: draft.id,
      from: draft.date,
      date
    }).catch(() => ({ error: 'The day was not changed. Try again.' }))
    if ('error' in result) setError(result.error)
    else await refresh()
    setMoving(false)
  }
  return (
    <article className="autopilot-draft" aria-label={draft.title}>
      <div>
        <h2>
          {draft.notFinal
            ? 'Do you want to keep this one?'
            : 'Is this one final?'}
        </h2>
        <p>
          {[
            draft.title,
            draft.date
              ? `${dayLabel(draft.date)}${draft.time ? ` at ${draft.time}` : ''}`
              : 'No day yet',
            draft.audienceLabel
          ]
            .filter(Boolean)
            .join(', ')}
        </p>
      </div>
      {draft.notFinal ? <p>{draft.notFinal}</p> : null}
      {passed && draft.canMove ? (
        <label className="autopilot-day">
          New day
          <input
            type="date"
            min={today}
            disabled={moving}
            onChange={(e) => {
              if (e.target.value > today) void move(e.target.value)
            }}
          />
        </label>
      ) : null}
      {fix ? (
        <FixText
          draft={fix}
          ask={wish}
          setAsk={setWish}
          onRewritten={setRewritten}
          onDone={onReplaced}
        />
      ) : draft.referenceCampaign && draft.html && !draft.notFinal ? null : (
        <div className="autopilot-say">
          <input
            aria-label="Tell GROS what to change"
            placeholder="Tell GROS what to change"
            maxLength={400}
            value={wish}
            disabled={busy}
            onChange={(e) => setWish(e.target.value)}
          />
        </div>
      )}
      {error ? <p role="alert">{error}</p> : null}
      <div className="autopilot-actions">
        {draft.notFinal ? null : (
          <Button
            size="row"
            label="It is final"
            // Words he typed for GROS are not in the email yet.
            disabled={busy || moving || rewritten || Boolean(wish.trim())}
            {...working('final')}
            onClick={() => answer('final')}
          />
        )}
        <Button
          size="row"
          kind={draft.notFinal ? 'main' : 'outline'}
          label="Keep it in the strategy"
          disabled={busy || moving || rewritten}
          {...working('keep')}
          onClick={() => answer('keep', wish.trim())}
        />
        {draft.referenceCampaign && draft.html ? (
          <Button
            size="row"
            kind="outline"
            label="Change it with GROS"
            disabled={busy || moving}
            onClick={() => setEditing(true)}
          />
        ) : null}
        <Button
          size="row"
          kind="quiet"
          label="Leave it to GROS"
          disabled={busy || moving}
          {...working('gros')}
          onClick={() => answer('gros')}
        />
      </div>
      {waiting > 1 ? (
        <p>
          {waiting - 1} more {waiting === 2 ? 'draft' : 'drafts'} after this
          one.
        </p>
      ) : null}
      {editing ? (
        <ReferenceCampaignModal
          campaignId={draft.referenceCampaign}
          appearance="campaigns"
          onClose={() => {
            setEditing(false)
            void refresh()
          }}
        />
      ) : null}
    </article>
  )
}
