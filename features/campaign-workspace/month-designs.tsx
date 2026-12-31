'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight } from 'lucide-react'
import { stealClaudeUrl } from '@/features/client-design/skill'
import { CreditNote } from '@/features/credits/note'
import type { CampaignCard } from './contracts'
import { DesignFinder } from './design-finder'
import type { CampaignDesign } from './design-model'
import { dateLabel } from './month-dates'
import {
  madeCard,
  madeFrom,
  planDesignWords,
  planMissing,
  type Planned,
  type PlanOptions
} from './month-board'
import { makePlanned } from './month-create'
import { planDesigns, type PlanDesign } from './month-board-actions'
import { CampaignPreview } from './preview'
import { setupCall } from './setup-client'
import {
  setupResultSchema,
  type SetupResult,
  type SetupRow
} from './setup-contract'

const keyOf = (c: Planned) => `${c.date}|${c.title}`

/** The email a setup became, on the calendar. */
function cardOf(
  setup: SetupRow,
  result: SetupResult | null,
  cards: readonly CampaignCard[]
) {
  return cards.find(
    (card) =>
      card.setupId === setup.id ||
      result?.jobs.some((job) => job.id === card.id) ||
      (card.setupTitle === setup.input.title && card.date === setup.input.date)
  )
}

/**
 * CAMP-MONTH-001: every email of the month with a design, made in one go. An
 * email that is already made is shown as it is and never made again.
 */
export function MonthDesigns({
  chat,
  list,
  options,
  optionsError,
  setups,
  readSetups,
  cards,
  today,
  locked,
  choose,
  fix,
  back,
  refresh,
  onDone
}: {
  chat: string
  list: Planned[]
  options: PlanOptions | null
  optionsError: string
  setups: SetupRow[] | null
  readSetups: () => Promise<unknown>
  cards: readonly CampaignCard[]
  today: string
  locked: boolean
  choose: (index: number, design: CampaignDesign) => void
  fix: (index: number) => void
  back: () => void
  refresh: () => void
  onDone: () => void
}) {
  const [designs, setDesigns] = useState<Record<string, PlanDesign>>({})
  /** The designs shown are for this plan; another one is read first. */
  const [loaded, setLoaded] = useState('')
  const known = useRef<Record<string, PlanDesign>>({})
  const [error, setError] = useState('')
  const [picking, setPicking] = useState<number | null>(null)
  const top = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Another step starts at its top, not where the last one was scrolled to.
    top.current?.parentElement?.scrollTo?.(0, 0)
  }, [picking])
  const [making, setMaking] = useState<string | null>(null)
  const [failed, setFailed] = useState<Record<string, string>>({})
  const [opened, setOpened] = useState<string[]>([])
  const closed = useRef(false)
  useEffect(() => {
    closed.current = false
    return () => {
      closed.current = true
    }
  }, [])

  const designed = list.filter((c) => c.channel === 'email_design')
  const wanted = JSON.stringify(
    designed.map((c) => [keyOf(c), c.reference, planDesignWords(c)])
  )
  const reading = loaded !== wanted
  useEffect(() => {
    const items = JSON.parse(wanted) as [string, string | null, string][]
    // What he already saw stays: only new emails and other choices are read.
    const kept = Object.fromEntries(
      items.flatMap(([key, reference]) => {
        const had = known.current[key]
        return had && (!reference || reference === had.id) ? [[key, had]] : []
      })
    )
    const missing = items.filter(([key]) => !kept[key])
    let current = true
    void (
      missing.length
        ? planDesigns({
            items: missing.map(([, reference, words], i) => ({
              key: String(i),
              reference,
              words
            })),
            taken: Object.values(kept).map((d) => d.id)
          })
        : Promise.resolve({ designs: {} as Record<string, PlanDesign | null> })
    )
      .catch(() => ({ error: 'Your designs could not be read just now.' }))
      .then((read) => {
        if (!current) return
        setLoaded(wanted)
        setError('error' in read ? read.error : '')
        const all: Record<string, PlanDesign> = { ...kept }
        if ('designs' in read)
          missing.forEach(([key], i) => {
            const design = read.designs[String(i)]
            if (design) all[key] = design
          })
        known.current = all
        setDesigns(all)
      })
    return () => {
      current = false
    }
  }, [wanted])
  useEffect(() => {
    // Back from the Claude tab: a finished email shows at once.
    const read = () => refresh()
    window.addEventListener('focus', read)
    return () => window.removeEventListener('focus', read)
  }, [refresh])

  const rows = list.map((c, index) => {
    const design = designs[keyOf(c)] ?? null
    const full =
      c.channel === 'email_design'
        ? { ...c, reference: design?.id ?? c.reference }
        : c
    const setup = madeFrom(c, setups ?? [])
    const result = setupResultSchema.safeParse(setup?.result).data ?? null
    const card = setup ? cardOf(setup, result, cards) : madeCard(c, cards)
    const job = result?.jobs.find((j) => j.kind === 'reference')?.id
    const finished =
      !!card && ['ready', 'scheduled', 'sent'].includes(card.state)
    return {
      c,
      index,
      design,
      full,
      made: !!setup || !!card,
      card,
      finished,
      claude: job && !finished ? job : null,
      problem:
        setup || card || !options ? null : planMissing(full, options, today)
    }
  })
  const waiting =
    reading && designed.length > 0 && !error ? 'Finding a design for each…' : ''
  const ready = rows.filter((r) => !r.made && !r.problem)
  const stuck = rows.filter((r) => !r.made && r.problem).length
  const claude = rows.filter((r) => r.claude)
  const next = claude.find((r) => !opened.includes(r.claude!)) ?? claude[0]

  async function create() {
    if (!options || making || locked) return
    setFailed({})
    for (const { c, full } of ready) {
      // He closed the window: what is not started yet waits for him.
      if (closed.current) break
      const key = keyOf(c)
      setMaking(key)
      try {
        await makePlanned(
          chat,
          full,
          options,
          setupCall,
          (ms) => new Promise((done) => setTimeout(done, ms))
        )
      } catch (e) {
        const message =
          e instanceof Error ? e.message : 'This email could not be made.'
        setFailed((now) => ({ ...now, [key]: message }))
      }
      await readSetups()
    }
    setMaking(null)
    refresh()
  }

  if (picking !== null && list[picking]) {
    const c = list[picking]
    return (
      <div className="month-board" ref={top}>
        <header>
          <div>
            <h3>Design for {c.title}</h3>
          </div>
          <button
            type="button"
            className="campaign-text-button"
            onClick={() => setPicking(null)}
          >
            <ArrowLeft size={16} aria-hidden="true" /> All emails
          </button>
        </header>
        <DesignFinder
          key={keyOf(c)}
          gallery
          autoBrowse
          like={planDesignWords(c)}
          action="Use this design"
          choose={(design) => {
            known.current = { ...known.current, [keyOf(c)]: design }
            setDesigns(known.current)
            setPicking(null)
            choose(picking, design)
          }}
        />
      </div>
    )
  }

  const allMade = rows.every((r) => r.made)
  return (
    <div className="month-board" ref={top}>
      <header>
        <div>
          <h3>
            {allMade
              ? `${rows.filter((r) => r.finished).length} of ${rows.length} emails ready`
              : 'A design for each email'}
          </h3>
          {waiting ? <p role="status">{waiting}</p> : null}
        </div>
        <button
          type="button"
          className="campaign-text-button"
          disabled={!!making}
          onClick={back}
        >
          <ArrowLeft size={16} aria-hidden="true" /> Back to the plan
        </button>
      </header>
      {error || optionsError ? (
        <p role="alert" className="month-error">
          {optionsError || error}
        </p>
      ) : null}
      <ul className="month-designs" aria-label="Designs of this month">
        {rows.map((r) => {
          const key = keyOf(r.c)
          const state =
            making === key
              ? 'Making it…'
              : r.made
                ? r.finished
                  ? 'Ready'
                  : r.claude
                    ? 'Waits for Claude to design it'
                    : r.card?.state === 'failed'
                      ? (r.card.statusLabel ?? 'Stopped. Open it to see why')
                      : r.c.channel === 'sms'
                        ? 'Saved. Write it on the calendar'
                        : 'GROS is making it'
                : null
          return (
            <li key={key} data-made={r.made || undefined}>
              <CampaignPreview
                title={r.c.title}
                channel={r.c.channel}
                html={r.card?.html ?? r.design?.html ?? null}
                text={
                  r.card?.text ??
                  (r.c.channel === 'email_design' ? null : r.c.goal)
                }
              />
              <div>
                <strong>{r.c.title}</strong>
                <small>{dateLabel(r.c.date)}</small>
                {failed[key] ? (
                  <em role="alert">{failed[key]}</em>
                ) : r.problem ? (
                  <em>{r.problem}</em>
                ) : state ? (
                  <small role="status">{state}</small>
                ) : !reading &&
                  r.c.channel === 'email_design' &&
                  !r.full.reference ? (
                  <small>GROS designs it from your brand</small>
                ) : null}
                {r.made ? null : (
                  <span className="month-design-actions">
                    {r.c.channel === 'email_design' ? (
                      <button
                        type="button"
                        aria-label={`Change the design of ${r.c.title}`}
                        disabled={locked || !!making}
                        onClick={() => setPicking(r.index)}
                      >
                        Change design
                      </button>
                    ) : null}
                    <button
                      type="button"
                      aria-label={`Change ${r.c.title}`}
                      disabled={locked || !!making}
                      onClick={() => fix(r.index)}
                    >
                      Change email
                    </button>
                  </span>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      <footer>
        {!allMade ? (
          <>
            <span>
              {stuck ? (
                `${stuck} ${stuck === 1 ? 'email needs' : 'emails need'} a choice first`
              ) : (
                <CreditNote emails={ready.length} />
              )}
            </span>
            <button
              type="button"
              className="campaign-button"
              disabled={
                !ready.length || !options || !setups || locked || !!waiting
              }
              aria-busy={making ? true : undefined}
              onClick={() => void create()}
            >
              Create {ready.length} {ready.length === 1 ? 'email' : 'emails'}
            </button>
          </>
        ) : next ? (
          <>
            <button
              type="button"
              className="campaign-text-button"
              onClick={onDone}
            >
              Open calendar
            </button>
            <a
              className="campaign-button"
              href={stealClaudeUrl(next.claude!)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpened((now) => [...now, next.claude!])}
            >
              Design “{next.c.title}” in Claude{' '}
              <ArrowUpRight size={18} aria-hidden="true" />
            </a>
          </>
        ) : (
          <button type="button" className="campaign-button" onClick={onDone}>
            Open calendar
          </button>
        )}
      </footer>
    </div>
  )
}
