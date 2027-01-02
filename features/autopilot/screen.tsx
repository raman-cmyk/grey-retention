'use client'

import { useEffect, useState, type ReactNode } from 'react'
import type { Route } from 'next'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { Check, Minus } from 'lucide-react'
import { Button } from '@/components/gros/button'
import { usePressed } from '@/components/ui/use-pressed'
import { LetterPaper } from '@/features/campaign-workspace/letter-paper'
import { ReferenceCampaignModal } from '@/features/email-replica/campaign-modal'
import type { Step } from './process'
import type { RelookView } from './view'
import { comingWeeks } from './weeks'
import { plainYes, sends, type Pilot } from './pilot'
import {
  shortWhen,
  takeAsked,
  useAutopilot,
  whenLabel,
  type Autopilot
} from './provider'
import './autopilot.css'

const answerWords = {
  final: 'Goes out',
  keep: 'I make it new',
  gros: 'Not sent'
} as const

/** Something GROS says by itself, in the look of his replies. */
function Says({ children }: { children: ReactNode }) {
  return (
    <li className="autopilot min-w-0">
      <p className="mb-2 text-xs font-semibold text-[var(--forest)]">GROS</p>
      <div className="autopilot-says">{children}</div>
    </li>
  )
}

/** Every coming campaign: when, its name, and a way to stop it. */
function ComingList({ pilot }: { pilot: Autopilot }) {
  const { view, busy } = pilot
  const working = usePressed(busy)
  return (
    <ul className="autopilot-list" aria-label="Coming campaigns">
      {view.upcoming.map((row) => (
        <li key={row.key}>
          <span>
            <small>
              {[shortWhen(row), row.format].filter(Boolean).join(', ')}
            </small>
            {row.href ? (
              <Link href={row.href as Route}>{row.title}</Link>
            ) : (
              <strong>{row.title}</strong>
            )}
            {row.problem ? (
              <small className="autopilot-problem">Needs you</small>
            ) : row.status === 'Scheduled' ? (
              <small>Scheduled in Klaviyo</small>
            ) : null}
          </span>
          {row.stop ? (
            <button
              type="button"
              className="autopilot-word autopilot-quiet"
              aria-label={`Do not send ${row.title}`}
              disabled={busy}
              {...working(row.key)}
              onClick={() => pilot.attempt(() => pilot.stop(row.key)!)}
            >
              Stop
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

const utc = (date: string) => new Date(`${date}T12:00:00Z`)
const part = (date: string, options: Intl.DateTimeFormatOptions) =>
  utc(date).toLocaleDateString('en-US', { ...options, timeZone: 'UTC' })

/** What goes out, week by week: the day stands left, the email beside it. */
function ComingCalendar({ pilot }: { pilot: Autopilot }) {
  const { view, busy } = pilot
  const working = usePressed(busy)
  return (
    <>
      {comingWeeks(view.upcoming, view.today).map((week) => (
        <section key={week.label} className="coming-week">
          <h3>{week.label}</h3>
          <ul>
            {week.rows.map((row) => (
              <li key={row.key}>
                {row.date ? (
                  <time dateTime={row.date}>
                    <span>{part(row.date, { weekday: 'short' })}</span>
                    <b>{part(row.date, { day: 'numeric' })}</b>
                  </time>
                ) : (
                  <span />
                )}
                <div>
                  {row.href ? (
                    <Link href={row.href as Route}>{row.title}</Link>
                  ) : (
                    <strong>{row.title}</strong>
                  )}
                  {row.problem ? (
                    <small className="autopilot-problem">Needs you</small>
                  ) : (
                    <small>
                      {[
                        row.time,
                        row.status === 'Scheduled'
                          ? 'Scheduled'
                          : row.ready
                            ? 'Ready'
                            : row.format
                      ]
                        .filter(Boolean)
                        .join(', ')}
                    </small>
                  )}
                </div>
                {row.stop ? (
                  <button
                    type="button"
                    className="autopilot-word autopilot-quiet coming-stop"
                    aria-label={`Do not send ${row.title}`}
                    disabled={busy}
                    {...working(row.key)}
                    onClick={() => pilot.attempt(() => pilot.stop(row.key)!)}
                  >
                    Stop
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}

/** What goes out next, beside the chat. */
export function AutopilotComing({ className }: { className?: string }) {
  const pilot = useAutopilot()
  if (!pilot) return null
  return (
    <section
      aria-label="Coming up"
      className={`autopilot flex flex-col rounded-[20px] bg-white ${className ?? ''}`}
    >
      <div className="flex min-h-16 items-center justify-between gap-3 pr-3.5 pl-6">
        <h2 className="text-sm font-semibold">Coming up</h2>
        <Link
          href={'/plan' as Route}
          className="rounded-lg px-2.5 py-2 text-sm font-medium hover:bg-[var(--mist)]"
        >
          Open calendar
        </Link>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        <ComingCalendar pilot={pilot} />
      </div>
    </section>
  )
}

const marks = { done: Check, now: null, next: null, stop: Minus } as const
const markWords = {
  done: 'Done',
  now: 'Working on it',
  next: 'Next',
  stop: 'Stopped'
} as const

/** How GROS runs the campaigns, and where he is now. */
function Process({ steps }: { steps: readonly Step[] }) {
  return (
    <ol className="autopilot-steps" aria-label="How I run your campaigns">
      {steps.map((step) => {
        const Icon = marks[step.state]
        return (
          <li key={step.label} data-state={step.state}>
            <span role="img" aria-label={markWords[step.state]}>
              {Icon ? <Icon aria-hidden size={13} strokeWidth={3} /> : null}
            </span>
            <strong>{step.label}</strong>
            {step.note || step.fix ? (
              <small>
                {step.note}
                {step.fix ? (
                  <>
                    {' '}
                    <Link href={step.fix.href as Route}>{step.fix.label}</Link>
                  </>
                ) : null}
              </small>
            ) : null}
          </li>
        )
      })}
    </ol>
  )
}

const changeWords = {
  added: 'You added',
  moved: 'You moved',
  removed: 'You took out',
  edited: 'You changed'
} as const
const dayOnly = (day: string | null) => shortWhen({ date: day, time: null })

/** AUTO-RELOOK-001: his changes by hand, and what GROS did about them. */
function Relook({ relook }: { relook: RelookView }) {
  const { changes, out, added } = relook
  const [first] = changes
  return (
    <>
      <p>
        {changes.length === 1
          ? `${changeWords[first!.kind]} “${first!.title}”.`
          : `You made ${changes.length} changes.`}{' '}
        {out.length || added.length
          ? 'I changed my plan.'
          : 'My plan still fits.'}
      </p>
      {out.length || added.length ? (
        <ul className="autopilot-list" aria-label="What I changed">
          {out.map((row) => (
            <li key={`out-${row.title}-${row.day}`}>
              <span>
                <small>Out, {dayOnly(row.day)}</small>
                <strong>{row.title}</strong>
                {row.reason ? <small>{row.reason}</small> : null}
              </span>
            </li>
          ))}
          {added.map((row) => (
            <li key={`new-${row.title}-${row.day}`}>
              <span>
                <small>New, {dayOnly(row.day)}</small>
                <strong>{row.title}</strong>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  )
}

/**
 * ASK-CHAT-001: what GROS shows first in a new chat: his five steps, and only
 * what he cannot do alone.
 */
export function AutopilotOpening({
  list = false
}: {
  /** The coming campaigns have no place beside the chat now. */
  list?: boolean
}) {
  const pilot = useAutopilot()
  const working = usePressed(!!pilot?.busy)
  if (!pilot) return null
  const { view, busy } = pilot
  const going = view.state === 'reviewing' && !!view.draft
  // While he goes through his drafts he can take an answer back; later only
  // one that needs a word from him is worth reading.
  const coming = new Set(view.upcoming.map((u) => u.key))
  const told = view.answers.filter(
    (a) =>
      !a.used &&
      (a.problem ||
        (view.state === 'reviewing' &&
          a.answer !== 'gros' &&
          !coming.has(a.card)))
  )
  const stuck = view.upcoming.filter((u) => u.problem)
  return (
    <>
      {going ? null : (
        <Says>
          <Process steps={view.steps} />
        </Says>
      )}
      {view.relook && !going ? (
        <Says>
          <Relook relook={view.relook} />
        </Says>
      ) : null}
      {list && view.upcoming.length ? (
        <Says>
          <ComingList pilot={pilot} />
        </Says>
      ) : null}
      {stuck.length || told.length ? (
        <Says>
          <ul className="autopilot-list" aria-label="I need you for">
            {stuck.map((row) => (
              <li key={row.key}>
                <span>
                  {row.href ? (
                    <Link href={row.href as Route}>{row.title}</Link>
                  ) : (
                    <strong>{row.title}</strong>
                  )}
                  <small>{row.problem}</small>
                </span>
              </li>
            ))}
            {told.map((a) => (
              <li key={a.card}>
                <span>
                  <strong>{a.title}</strong>
                  <small className={a.problem ? 'autopilot-problem' : ''}>
                    {a.problem ?? answerWords[a.answer]}
                  </small>
                </span>
                <button
                  type="button"
                  className="autopilot-word"
                  aria-label={`Undo your answer for ${a.title}`}
                  disabled={busy}
                  {...working(`undo-${a.card}`)}
                  onClick={() =>
                    pilot.attempt(() => pilot.undo(a.card, a.title))
                  }
                >
                  Undo
                </button>
              </li>
            ))}
          </ul>
        </Says>
      ) : null}
    </>
  )
}

/** What GROS needs from him now: one yes, one draft, or nothing. */
export function AutopilotAsk() {
  const pilot = useAutopilot()
  if (!pilot) return null
  const { view, note, error, editing } = pilot
  return (
    <>
      {note ? (
        <Says>
          <p role="status">{note}</p>
        </Says>
      ) : null}
      {view.draft ? (
        <Says>
          <DraftQuestion key={view.draft.id} pilot={pilot} />
        </Says>
      ) : view.state === 'reviewing' ? (
        <Says>
          <TakeOver pilot={pilot} />
        </Says>
      ) : view.waiting ? (
        <Says>
          <p>
            {drafts(view.waiting)} not on my plan.{' '}
            <button
              type="button"
              className="autopilot-word"
              onClick={pilot.openDrafts}
            >
              Show me
            </button>
          </p>
        </Says>
      ) : null}
      {error ? (
        <li className="autopilot">
          <p role="alert">{error}</p>
        </li>
      ) : null}
      {editing?.referenceCampaign ? (
        <li>
          <ReferenceCampaignModal
            campaignId={editing.referenceCampaign}
            appearance="campaigns"
            onClose={pilot.closeEditor}
          />
        </li>
      ) : null}
    </>
  )
}

const drafts = (n: number) => (n === 1 ? '1 draft is' : `${n} drafts are`)

/** The one question before GROS starts. */
function TakeOver({ pilot }: { pilot: Autopilot }) {
  const working = usePressed(pilot.busy)
  const { waiting } = pilot.view
  return (
    <>
      <p>
        Shall I take over?
        {waiting
          ? ` I make new emails. Your ${waiting === 1 ? 'old draft is' : `${waiting} old drafts are`} not sent.`
          : ''}
      </p>
      <div className="autopilot-actions">
        <Button
          size="row"
          label="Yes, take over"
          disabled={pilot.busy}
          {...working('finish')}
          onClick={() => pilot.attempt(pilot.finish)}
        />
        {waiting ? (
          <Button
            size="row"
            kind="quiet"
            label="Show me the drafts"
            disabled={pilot.busy}
            onClick={pilot.openDrafts}
          />
        ) : null}
      </div>
    </>
  )
}

function DraftQuestion({ pilot }: { pilot: Autopilot }) {
  const { view, busy, letter } = pilot
  const working = usePressed(busy)
  const draft = view.draft!
  const passed = !draft.date || draft.date <= view.today
  const others = view.waiting - 1
  const design = draft.referenceCampaign && draft.html && !draft.notFinal
  if (letter.letter)
    return (
      <>
        <p>Here are the new words.</p>
        <div className="autopilot-actions">
          <Button
            size="row"
            label="Use the new words"
            disabled={busy}
            {...working('use')}
            onClick={() => pilot.attempt(pilot.takeLetter)}
          />
          <Button
            size="row"
            kind="quiet"
            label="Keep the old words"
            disabled={busy}
            onClick={letter.drop}
          />
        </div>
      </>
    )
  return (
    <article className="autopilot-says" aria-label={draft.title}>
      <p>
        {draft.notFinal ? (
          <>
            “{draft.title}”: {draft.notFinal}
          </>
        ) : (
          <>
            “{draft.title}” is ready for {whenLabel(draft)}
            {draft.audienceLabel ? `, to ${draft.audienceLabel}` : ''}. Shall I
            send it?
          </>
        )}
      </p>
      {passed && draft.canMove ? (
        <label className="autopilot-day">
          New day
          <input
            type="date"
            min={view.today}
            disabled={busy}
            onChange={(e) => {
              const day = e.target.value
              if (day > view.today) pilot.attempt(() => pilot.move(draft, day))
            }}
          />
        </label>
      ) : null}
      <div className="autopilot-actions">
        {draft.notFinal ? null : (
          <Button
            size="row"
            label="Yes, send it"
            disabled={busy}
            {...working('final')}
            onClick={() =>
              pilot.attempt(() =>
                pilot.answer(draft, 'final', { seen: draft.version })
              )
            }
          />
        )}
        {draft.notFinal ? (
          <Button
            size="row"
            label="Make it new"
            disabled={busy}
            {...working('keep')}
            onClick={() => pilot.attempt(() => pilot.answer(draft, 'keep'))}
          />
        ) : null}
        <Button
          size="row"
          kind="quiet"
          label="Skip it"
          disabled={busy}
          {...working('gros')}
          onClick={() => pilot.attempt(() => pilot.answer(draft, 'gros'))}
        />
      </div>
      {design || others > 0 ? (
        <p className="autopilot-more">
          {design ? (
            <button
              type="button"
              className="autopilot-word"
              onClick={pilot.openEditor}
            >
              Change the design
            </button>
          ) : null}
          {others > 0 ? (
            <>
              <span>{others} more</span>
              <button
                type="button"
                className="autopilot-word"
                disabled={busy}
                {...working('finish')}
                onClick={() => pilot.attempt(pilot.finish)}
              >
                You decide the rest
              </button>
            </>
          ) : null}
        </p>
      ) : null}
    </article>
  )
}

/** The email GROS asks about, big beside the chat; null without one. */
export function DraftPaper({ pilot }: { pilot: Autopilot }) {
  const { draft } = pilot.view
  if (pilot.letter.letter)
    return (
      <div className="autopilot-paper">
        <LetterPaper letter={pilot.letter.letter} busy={pilot.busy} />
      </div>
    )
  if (draft?.html)
    return (
      <iframe
        key={draft.id}
        className="autopilot-frame"
        title={`${draft.title} email`}
        srcDoc={draft.html}
        sandbox=""
        referrerPolicy="no-referrer"
      />
    )
  return <p className="autopilot-text">{draft?.text}</p>
}
/** There is an email to show beside the question. */
export const hasPaper = (pilot: Autopilot | null) =>
  !!(pilot?.letter.letter || pilot?.view.draft?.html || pilot?.view.draft?.text)

const confirmWords = (pilot: Pilot, view: Autopilot['view']) =>
  pilot.do === 'final'
    ? view.draft?.id === pilot.id && !view.draft.notFinal
      ? 'Yes, send it'
      : null
    : view.waiting || view.state === 'reviewing'
      ? 'Yes, take over'
      : null

/**
 * Under a reply: GROS does what he asked and says so. An order that lets
 * emails go out needs his plain yes; anything less clear gets one button.
 */
export function PilotDone({
  order,
  turn,
  said,
  facing
}: {
  order: Pilot
  turn: string
  /** His own message. */
  said: string
  /** The draft GROS asks about is on his screen now. */
  facing: boolean
}) {
  const pilot = useAutopilot()
  const run = pilot?.runs[turn]
  const start = pilot?.run
  useEffect(() => {
    if (!start) return
    const seen = takeAsked(turn)
    if (seen && (!sends(order) || (seen.facing && plainYes(said))))
      void start(turn, order, seen)
    // Once for this reply, whatever changes on the screen after it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn])
  if (!pilot) return null
  if (run)
    return (
      <p
        role={run.state === 'failed' ? 'alert' : 'status'}
        className="autopilot-done"
        data-state={run.state}
      >
        {run.state === 'doing' ? 'One moment…' : run.words}
      </p>
    )
  // A yes for an email he cannot see here is no yes.
  if (order.do === 'final' && !facing)
    return pilot.view.draft?.id === order.id ? (
      <p className="autopilot-done">
        Open a new chat to see the email first. Nothing is sent yet.
      </p>
    ) : null
  const label = sends(order) ? confirmWords(order, pilot.view) : null
  return label ? (
    <div className="autopilot-actions my-4">
      <Button
        size="row"
        label={label}
        disabled={pilot.busy}
        onClick={() =>
          void pilot.run(turn, order, {
            facing,
            draft: pilot.view.draft?.id ?? null,
            version: pilot.view.draft?.version ?? null
          })
        }
      />
    </div>
  ) : null
}

/** In the header of the chat: Autopilot is on, and the way to stop it. */
export function AutopilotSwitch() {
  const pilot = useAutopilot()
  const [asked, setAsked] = useState(false)
  if (!pilot) return null
  return (
    <div role="group" aria-label="Autopilot" className="autopilot-switch">
      <span>{asked ? 'Stop sending by myself?' : 'Autopilot is on'}</span>
      {asked ? (
        <button
          type="button"
          className="autopilot-word"
          disabled={pilot.busy}
          onClick={() => setAsked(false)}
        >
          Keep it on
        </button>
      ) : null}
      <button
        type="button"
        className="autopilot-word"
        disabled={pilot.busy}
        aria-busy={asked && pilot.busy}
        onClick={() => (asked ? pilot.attempt(pilot.off) : setAsked(true))}
      >
        Turn off
      </button>
    </div>
  )
}
