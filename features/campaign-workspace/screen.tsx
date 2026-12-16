'use client'
import { CampaignModeControl, BuildDeliveryControl } from './delivery-controls'
import { CampaignOpportunitiesPanel } from './opportunities-panel'
import { CampaignSetupPanel, SavedCampaignSetups } from './setup-panel'
import { audienceContext } from '@/features/audiences/campaign-intent'
import { useContext, useEffect, useRef, useState } from 'react'
import { CampaignReplyContext } from './reply-context'
import type { Route } from 'next'
import { useRouter } from 'next/navigation'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import {
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Plus,
  Sparkles,
  X
} from 'lucide-react'
import { AppPage } from '@/components/gros/nav'
import { Mark } from '@/components/gros/mark'
import { Conversation } from '@/features/gros/conversation'
import { ProposalsCard } from '@/features/gros/screen'
import type { AskView } from '@/features/gros/read-model'
import { CampaignPreview } from './preview'
import { campaignIcon, CampaignPlanReviewContext } from './chat-ui'
import {
  adjacentMonth,
  campaignStateLabels as states,
  compareCampaigns,
  formatLabel,
  monthDays,
  type CampaignCard
} from './contracts'
import type { CampaignPageData } from './data'
import { ReferenceCampaignModal } from '@/features/email-replica/campaign-modal'
import { DesignFinder } from './design-finder'
import type { CampaignDesign } from './design-model'
import { findPlaybook } from './playbooks'
import { PlaybookPicker, SequencePlanner } from './sequence-planner'
import type { SetupInput } from './setup-contract'
import {
  CampaignList,
  CampaignProgress,
  SentCampaignDetails
} from './campaign-list'
import {
  openingContext,
  openingQuery,
  type CampaignOpening as Opening
} from './creation'

type Mode = Opening['mode']
const titles: Record<Mode, string> = {
  sequence: 'Launch a campaign sequence',
  single: 'Pick a campaign'
}
const labelDate = (
  day: string,
  options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }
) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', {
    ...options,
    timeZone: 'UTC'
  })

export function CampaignScreen({
  data,
  chat,
  initial,
  audienceProblem
}: {
  audienceProblem?: string
  data: CampaignPageData
  chat: AskView | null
  initial: Opening | null
}) {
  const router = useRouter()
  const [opening, setOpening] = useState<Opening | null>(initial)
  const [direct, setDirect] = useState(false)
  const [resumeSetup, setResumeSetup] = useState<string | undefined>()
  const [setupKey, setSetupKey] = useState(0)
  const [seed, setSeed] = useState<Partial<SetupInput>>()
  const [newChoices, setNewChoices] = useState(false)
  const [pickReference, setPickReference] = useState(false)
  const [list, setList] = useState(false)
  const [listDay, setListDay] = useState<{
    month: string
    date: string
  } | null>(null)
  const [filter, setFilter] = useState('all')
  const [selected, setSelected] = useState<CampaignCard | null>(null)
  const [referenceCampaign, setReferenceCampaign] = useState<string | null>(
    null
  )
  function selectCampaign(c: CampaignCard) {
    if (c.setupId) {
      setResumeSetup(c.setupId)
      setDirect(true)
      open('single')
    } else if (c.referenceCampaign) setReferenceCampaign(c.referenceCampaign)
    else setSelected(c)
  }
  const [chosenDesign, setChosenDesign] = useState<CampaignDesign | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const previewDialog = useRef<HTMLDialogElement>(null)
  const origin = useRef<HTMLElement | null>(null)
  const newCampaignButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const el = dialog.current
    if (!el) return
    if (opening && !el.open) el.showModal()
    if (!opening && el.open) {
      el.close()
      origin.current?.focus()
    }
    if (!opening) return
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = before
    }
  }, [opening])
  useEffect(() => {
    const el = previewDialog.current
    if (selected && el && !el.open) el.showModal()
    if (!selected && el?.open) {
      el.close()
      origin.current?.focus()
    }
    if (!selected) return
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = before
    }
  }, [selected])
  const base = `/plan?month=${data.month}`
  function open(
    mode: Mode,
    date = data.today,
    chatId?: string,
    intent: Pick<Opening, 'purpose' | 'reference' | 'audience'> = {}
  ) {
    if (!opening && !selected)
      origin.current = document.activeElement as HTMLElement | null
    const next = {
      mode,
      ...intent,
      date: date < data.today ? data.today : date,
      chat: chatId
    }
    setOpening(next)
    router.replace(
      `${base}&${openingQuery(next)}${chatId ? `&chat=${chatId}` : ''}` as Route,
      { scroll: false }
    )
  }
  function close() {
    if (direct) setSetupKey((k) => k + 1)
    setDirect(false)
    setResumeSetup(undefined)
    setSeed(undefined)
    setPickReference(false)
    setOpening(null)
    router.replace(base as Route, { scroll: false })
  }
  const cards = data.cards.filter(
    (c) => filter === 'all' || c.channel === filter
  )
  const monthCards = cards.filter((c) => c.date?.startsWith(data.month))
  const day = listDay?.month === data.month ? listDay.date : null
  const scheduled = monthCards
    .filter((c) => c.state === 'scheduled')
    .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))
  const drafts = cards.filter(
    (c) =>
      !['scheduled', 'sent'].includes(c.state) &&
      (!c.date || c.date.startsWith(data.month))
  )
  const calendar = monthDays(data.month)
  const holidays =
    data.holidays?.dates.filter((d) => d.date.startsWith(data.month)) ?? []
  const modalBase = opening ? `${base}&${openingQuery(opening)}` : base
  function startNew(kind: 'single' | 'sequence' | 'steal') {
    setNewChoices(false)
    setResumeSetup(undefined)
    setSeed(undefined)
    setDirect(false)
    setPickReference(kind === 'steal')
    open(kind === 'sequence' ? 'sequence' : 'single')
    origin.current = newCampaignButton.current
  }
  function reuse(c: CampaignCard) {
    setSelected(null)
    setSeed({
      ...c.reuse,
      title: c.title.slice(0, 120),
      brief: (c.subject ?? c.title).slice(0, 300),
      channel: c.channel,
      ...(c.referenceDesign
        ? { mode: 'steal', reference: c.referenceDesign }
        : {})
    })
    setDirect(true)
    open('single', data.today, undefined, { reference: c.referenceDesign })
  }
  function showList(date: string | null = null) {
    setListDay(date ? { month: data.month, date } : null)
    setList(true)
  }
  const upcomingHolidays = holidays
    .filter((h) => h.date >= data.today)
    .map((h) => `${h.date}: ${h.name}`)
  const sequence =
    opening?.mode === 'sequence' ? (
      <SequencePlanner
        purpose={opening.purpose}
        date={opening.date}
        today={data.today}
        references={data.references}
        audience={opening.audience}
        holidays={upcomingHolidays}
        onSetup={
          data.owner
            ? (choices) => {
                setSeed({ ...choices, mode: 'sequence' })
                setDirect(true)
              }
            : undefined
        }
      />
    ) : null
  return (
    <AppPage current="plan" title="Campaigns" hideHeading>
      <div className="campaign-workspace">
        {data.error ? (
          <p role="alert" className="campaign-error">
            {data.error}
          </p>
        ) : null}
        <section className="campaign-calendar" aria-label="Campaign dates">
          <div className="campaign-section-heading">
            <div className="campaign-month-control">
              <h2 className="type-heading">
                {labelDate(`${data.month}-01`, {
                  month: 'long',
                  year: 'numeric'
                })}
              </h2>
              <Link
                className="campaign-icon-button"
                aria-label="Previous month"
                href={`/plan?month=${adjacentMonth(data.month, -1)}` as Route}
              >
                <ChevronLeft size={20} />
              </Link>
              <Link
                className="campaign-icon-button"
                aria-label="Next month"
                href={`/plan?month=${adjacentMonth(data.month, 1)}` as Route}
              >
                <ChevronRight size={20} />
              </Link>
              <Link
                className="campaign-text-button"
                href={`/plan?month=${data.today.slice(0, 7)}` as Route}
              >
                Today
              </Link>
            </div>
            <div className="campaign-view-actions">
              <div
                className="campaign-filters"
                role="group"
                aria-label="Campaign view"
              >
                <button
                  type="button"
                  aria-pressed={!list}
                  className={!list ? 'active' : ''}
                  onClick={() => setList(false)}
                >
                  Calendar
                </button>
                <button
                  type="button"
                  aria-pressed={list}
                  className={list ? 'active' : ''}
                  onClick={() => showList()}
                >
                  List
                </button>
              </div>
              <div
                className="campaign-new-choices"
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && newChoices) {
                    setNewChoices(false)
                    newCampaignButton.current?.focus()
                  }
                }}
              >
                <button
                  ref={newCampaignButton}
                  type="button"
                  className="campaign-button"
                  aria-expanded={newChoices}
                  aria-controls="campaign-new-choices"
                  onClick={() => setNewChoices((visible) => !visible)}
                >
                  <Plus size={18} /> New
                </button>
                {newChoices ? (
                  <div
                    id="campaign-new-choices"
                    role="group"
                    aria-label="New campaign options"
                  >
                    <button type="button" onClick={() => startNew('single')}>
                      One message
                    </button>
                    <button type="button" onClick={() => startNew('sequence')}>
                      A sequence
                    </button>
                    <button type="button" onClick={() => startNew('steal')}>
                      Steal an email
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
          {data.owner ? <CampaignModeControl /> : null}
          {list ? (
            <CampaignList
              cards={day ? cards : monthCards}
              day={day}
              clearDay={() => setListDay(null)}
              onSelect={(c) => {
                origin.current = document.activeElement as HTMLElement
                selectCampaign(c)
              }}
            />
          ) : (
            <>
              <div className="campaign-legend">
                <span>
                  <i className="scheduled-dot" />
                  Scheduled
                </span>
                <span>
                  <i className="draft-dot" />
                  Draft
                </span>
                <span>
                  <i className="holiday-dot" />
                  Opportunity
                </span>
              </div>
              <div
                className="campaign-calendar-scroll"
                role="region"
                aria-label="Month calendar"
                tabIndex={0}
              >
                <div className="campaign-weekdays">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(
                    (d) => (
                      <span key={d}>{d}</span>
                    )
                  )}
                </div>
                <div className="campaign-calendar-grid">
                  {calendar.map((day) => {
                    const daily = cards
                      .filter((c) => c.date === day.date)
                      .sort(compareCampaigns)
                    const dates = holidays.filter((d) => d.date === day.date)
                    return (
                      <div
                        key={day.date}
                        className={`campaign-day ${!day.current ? 'other-month' : ''} ${day.date === data.today ? 'is-today' : ''}`}
                      >
                        <button
                          type="button"
                          className="campaign-day-heading"
                          aria-label={`Plan a campaign for ${labelDate(day.date, { month: 'long', day: 'numeric', year: 'numeric' })}`}
                          onClick={() => open('single', day.date)}
                          disabled={day.date < data.today}
                        >
                          <span>{Number(day.date.slice(-2))}</span>
                          <Plus size={14} />
                        </button>
                        {dates.map((d) => (
                          <button
                            className="campaign-holiday"
                            key={d.name}
                            type="button"
                            onClick={() => open('single', d.date)}
                            disabled={d.date < data.today}
                          >
                            {d.name}
                          </button>
                        ))}
                        {daily.slice(0, 2).map((c) => {
                          const Icon = campaignIcon[c.channel]
                          return (
                            <button
                              key={c.id}
                              type="button"
                              className={`campaign-calendar-event ${c.state === 'scheduled' || c.state === 'sent' ? 'is-scheduled' : ''}`}
                              onClick={() => {
                                origin.current =
                                  document.activeElement as HTMLElement
                                selectCampaign(c)
                              }}
                            >
                              <Icon size={14} />
                              <span>{c.title}</span>
                            </button>
                          )
                        })}
                        {daily.length > 2 ? (
                          <button
                            type="button"
                            className="campaign-more"
                            onClick={() => showList(day.date)}
                          >
                            +{daily.length - 2} campaigns
                          </button>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              </div>
            </>
          )}
          <div className="campaign-calendar-footer">
            <span>
              {data.timezone}
              {data.holidays
                ? ` · ${data.holidays.country}${data.holidays.countrySource === 'guess' ? ' (inferred market)' : ''} holidays`
                : ' · Holiday calendar unavailable'}
            </span>
            <Link href="/holidays" className="campaign-text-button">
              Manage dates
            </Link>
          </div>
        </section>
        {data.owner ? (
          <SavedCampaignSetups
            key={setupKey}
            onResume={(id) => {
              setResumeSetup(id)
              setDirect(true)
              open('single')
            }}
          />
        ) : null}
        <div className="campaign-section-heading campaign-list-controls">
          <div className="campaign-filters" aria-label="Campaign format">
            {(['all', 'email_design', 'email_text', 'sms'] as const).map(
              (f) => (
                <button
                  type="button"
                  aria-pressed={filter === f}
                  key={f}
                  className={filter === f ? 'active' : ''}
                  onClick={() => setFilter(f)}
                >
                  {f === 'all' ? 'All campaigns' : formatLabel[f]}
                </button>
              )
            )}
          </div>
          <Link href="/plan/strategy" className="campaign-text-button">
            Existing strategy <ArrowRight size={16} />
          </Link>
        </div>
        {!list ? (
          <>
            <CampaignSection
              title="Scheduled campaigns"
              cards={scheduled}
              empty="No campaigns scheduled yet."
              onSelect={(c) => {
                origin.current = document.activeElement as HTMLElement
                selectCampaign(c)
              }}
            />
            <CampaignSection
              title="Draft campaigns"
              cards={drafts}
              empty="Your next campaign starts with GROS."
              onSelect={(c) => {
                origin.current = document.activeElement as HTMLElement
                selectCampaign(c)
              }}
              create={() => open('single', data.today)}
            />
            <CampaignSection
              title="Sent campaigns"
              cards={monthCards
                .filter((c) => c.state === 'sent')
                .sort(compareCampaigns)
                .reverse()}
              empty="No sent campaigns for this month."
              onSelect={(c) => {
                origin.current = document.activeElement as HTMLElement
                selectCampaign(c)
              }}
            />
          </>
        ) : null}
        <p className="campaign-reading-note">
          Latest saved work and GROS campaigns. Scheduled status comes from the
          last Klaviyo sync.
        </p>
        <CampaignOpportunitiesPanel owner={data.owner} />
        <section className="campaign-sequences" aria-label="Launch a sequence">
          <div className="campaign-section-heading">
            <h2 className="type-heading">Launch a sequence</h2>
          </div>
          <PlaybookPicker
            onPick={(p) =>
              open('sequence', data.today, undefined, { purpose: p.id })
            }
          />
        </section>
        <DesignFinder
          choose={(design) => {
            setChosenDesign(design)
            open('single', data.today, undefined, { reference: design.id })
          }}
        />
      </div>
      {referenceCampaign ? (
        <ReferenceCampaignModal
          campaignId={referenceCampaign}
          onSwap={
            data.owner
              ? (edits) => {
                  setReferenceCampaign(null)
                  setSeed({
                    title: edits.subject,
                    brief: edits.preview || edits.subject,
                    time: edits.time,
                    audience: edits.audience
                  })
                  setPickReference(true)
                  setDirect(false)
                  open('single', edits.date || data.today)
                }
              : undefined
          }
          onClose={() => {
            setReferenceCampaign(null)
            router.refresh()
          }}
        />
      ) : null}
      <dialog
        ref={dialog}
        className="campaign-dialog"
        aria-labelledby="campaign-dialog-title"
        onCancel={(e) => {
          e.preventDefault()
          close()
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) close()
        }}
      >
        {opening ? (
          <>
            <header className="campaign-dialog-header">
              <div>
                <Mark size={36} />
                <h2 id="campaign-dialog-title" className="type-heading">
                  {pickReference ? 'Steal an email' : titles[opening.mode]}
                </h2>
              </div>
              <button
                type="button"
                className="campaign-icon-button"
                aria-label="Close campaign planner"
                onClick={close}
              >
                <X size={22} />
              </button>
            </header>
            {data.owner && !direct && !pickReference ? (
              <button
                type="button"
                className="campaign-text-button"
                onClick={() => setDirect(true)}
              >
                Set up from your choices
              </button>
            ) : null}
            {opening.audience ? (
              <div className="campaign-audience-selection">
                <strong>{opening.audience.name}</strong>
                <span>
                  {opening.audience.sample
                    ? 'Sample audience'
                    : opening.audience.segmentId
                      ? 'Selected Klaviyo segment'
                      : 'Audience idea · Verify rules before sending'}
                </span>
              </div>
            ) : null}
            {audienceProblem ? (
              <p role="alert" className="campaign-modal-error">
                {audienceProblem}{' '}
                <Link href="/audiences?tab=segments">Back to Audiences</Link>
              </p>
            ) : pickReference ? (
              <DesignFinder
                autoBrowse
                choose={(design) => {
                  setChosenDesign(design)
                  setSeed((existing) =>
                    existing
                      ? {
                          ...existing,
                          mode: 'steal',
                          reference: design.id,
                          channel: 'email_design'
                        }
                      : undefined
                  )
                  setPickReference(false)
                  setDirect(data.owner)
                  open('single', opening.date, undefined, {
                    reference: design.id
                  })
                }}
              />
            ) : direct ? (
              <CampaignSetupPanel
                key={resumeSetup ?? openingQuery(opening)}
                opening={opening}
                today={data.today}
                references={
                  chosenDesign &&
                  chosenDesign.id === opening.reference &&
                  !data.references.some((r) => r.id === chosenDesign.id)
                    ? [
                        {
                          id: chosenDesign.id,
                          subject: chosenDesign.subject,
                          html: chosenDesign.html ?? ''
                        },
                        ...data.references
                      ]
                    : data.references
                }
                resume={resumeSetup}
                seed={seed}
                onDone={() => {
                  close()
                  router.refresh()
                }}
              />
            ) : chat?.kind === 'unread' ? (
              <>
                <p role="alert" className="campaign-modal-error">
                  {chat.reason}
                </p>
                {data.owner ? sequence : null}
              </>
            ) : chat?.kind === 'ready' ? (
              <CampaignPlanReviewContext.Provider
                value={
                  data.owner
                    ? (planned) => {
                        setSeed({
                          mode: 'single',
                          title: planned.title,
                          brief: planned.goal,
                          channel: planned.channel,
                          date:
                            planned.date < data.today
                              ? data.today
                              : planned.date,
                          reference: planned.reference
                        })
                        setDirect(true)
                        open('single', planned.date, opening.chat, {
                          reference: planned.reference ?? undefined,
                          audience: opening.audience
                        })
                      }
                    : null
                }
              >
                <Conversation
                  key={chat.open?.id ?? openingQuery(opening)}
                  view={chat}
                  assistant="GROS"
                  embedded={{
                    base: modalBase,
                    context: openingContext(opening),
                    title:
                      opening.mode === 'sequence'
                        ? `Let’s plan your ${findPlaybook(opening.purpose)?.name.toLowerCase() ?? 'launch'}.`
                        : 'What should we send?'
                  }}
                  intro={
                    !chat.open && sequence ? (
                      sequence
                    ) : !chat.open ? (
                      <PlanningIntro
                        opening={opening}
                        references={
                          chosenDesign &&
                          chosenDesign.id === opening.reference &&
                          !data.references.some((r) => r.id === chosenDesign.id)
                            ? [
                                {
                                  id: chosenDesign.id,
                                  subject: chosenDesign.subject,
                                  html: chosenDesign.html ?? ''
                                },
                                ...data.references
                              ]
                            : data.references
                        }
                        holidays={upcomingHolidays}
                      />
                    ) : undefined
                  }
                  proposals={
                    chat.open?.proposals.length ? (
                      <ProposalsCard proposals={chat.open.proposals} />
                    ) : null
                  }
                />
              </CampaignPlanReviewContext.Provider>
            ) : (
              <p role="status" className="campaign-modal-error">
                Opening GROS…
              </p>
            )}
          </>
        ) : null}
      </dialog>
      <dialog
        ref={previewDialog}
        className="campaign-dialog campaign-preview-dialog"
        aria-labelledby="campaign-preview-title"
        onCancel={(e) => {
          e.preventDefault()
          setSelected(null)
          origin.current?.focus()
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) setSelected(null)
        }}
      >
        {selected ? (
          <>
            <header className="campaign-dialog-header">
              <div>
                <h2 id="campaign-preview-title" className="type-heading">
                  {selected.title}
                </h2>
              </div>
              <button
                type="button"
                className="campaign-icon-button"
                aria-label="Close campaign preview"
                onClick={() => {
                  setSelected(null)
                  origin.current?.focus()
                }}
              >
                <X size={22} />
              </button>
            </header>
            <div className="campaign-full-preview">
              <p>
                {formatLabel[selected.channel]} ·{' '}
                {selected.statusLabel ?? states[selected.state]}
                {selected.date ? ` · ${labelDate(selected.date)}` : ''}
              </p>
              <CampaignProgress card={selected} />
              {selected.subject ? (
                <h3 className="type-body-strong">{selected.subject}</h3>
              ) : null}
              {selected.previewText ? <p>{selected.previewText}</p> : null}
              <dl className="campaign-results-metrics">
                {selected.audienceLabel ? (
                  <div>
                    <dt>Who</dt>
                    <dd>{selected.audienceLabel}</dd>
                  </div>
                ) : null}
                {selected.date ? (
                  <div>
                    <dt>When</dt>
                    <dd>
                      {labelDate(selected.date)}
                      {selected.time ? ` · ${selected.time}` : ''}
                    </dd>
                  </div>
                ) : null}
                <div>
                  <dt>How</dt>
                  <dd>{formatLabel[selected.channel]}</dd>
                </div>
              </dl>
              <CampaignPreview
                {...selected}
                scheduled={selected.state === 'scheduled'}
                large
              />
              {selected.state === 'sent' ? (
                <SentCampaignDetails
                  card={selected}
                  reuse={data.owner ? () => reuse(selected) : undefined}
                />
              ) : null}
              {data.owner &&
              selected.state !== 'sent' &&
              selected.href.startsWith('/plan/email/') ? (
                <BuildDeliveryControl build={selected.id} />
              ) : null}
              {selected.state === 'sent' ? null : selected.chat ? (
                <button
                  type="button"
                  className="campaign-button"
                  onClick={() => {
                    const c = selected
                    setSelected(null)
                    open('single', c.date ?? data.today, c.chat)
                  }}
                >
                  Continue with GROS <ArrowRight size={18} />
                </button>
              ) : selected.href.startsWith('https://www.klaviyo.com/') ? (
                <a
                  className="campaign-button"
                  href={selected.href}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open in Klaviyo <ArrowRight size={18} />
                </a>
              ) : (
                <Link className="campaign-button" href={selected.href as Route}>
                  Open campaign <ArrowRight size={18} />
                </Link>
              )}
            </div>
          </>
        ) : null}
      </dialog>
    </AppPage>
  )
}

function CampaignSection({
  title,
  cards,
  empty,
  onSelect,
  create
}: {
  title: string
  cards: CampaignCard[]
  empty: string
  onSelect: (card: CampaignCard) => void
  create?: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const shown = expanded ? cards : cards.slice(0, 6)
  return (
    <section className="campaign-section" aria-label={title}>
      <div className="campaign-section-heading">
        <h2 className="type-heading">
          {title} <span className="campaign-count">{cards.length}</span>
        </h2>
        {create ? (
          <button
            type="button"
            className="campaign-text-button"
            onClick={create}
          >
            <Plus size={18} /> New campaign
          </button>
        ) : null}
      </div>
      {cards.length ? (
        <div className="campaign-card-grid">
          {shown.map((c) => {
            const Icon = campaignIcon[c.channel]
            return (
              <button
                type="button"
                key={c.id}
                className={`campaign-card state-${c.state}`}
                onClick={() => onSelect(c)}
              >
                <div className="campaign-card-info">
                  <div className="campaign-card-type">
                    <Icon size={18} />
                    <span>{formatLabel[c.channel]}</span>
                  </div>
                  <span className={`campaign-status status-${c.state}`}>
                    {c.statusLabel ?? states[c.state]}
                  </span>
                  <h3>{c.title}</h3>
                  <span className="campaign-card-date">
                    {c.date
                      ? `${labelDate(c.date)}${c.time ? ` · ${c.time}` : ''}`
                      : 'No date selected'}
                  </span>
                  {c.subject ? <p>{c.subject}</p> : null}
                </div>
                <CampaignPreview
                  title={c.title}
                  channel={c.channel}
                  html={c.html}
                  text={c.text}
                  scheduled={c.state === 'scheduled'}
                />
              </button>
            )
          })}
        </div>
      ) : (
        <div className="campaign-empty">
          <CalendarDays size={24} />
          <p>{empty}</p>
          {create ? (
            <button className="campaign-button" type="button" onClick={create}>
              Create with GROS <Sparkles size={18} />
            </button>
          ) : (
            <span>Approved schedules will appear here.</span>
          )}
        </div>
      )}
      {cards.length > 6 ? (
        <button
          type="button"
          className="campaign-text-button"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? 'Show fewer' : `Show ${cards.length - 6} more`}
        </button>
      ) : null}
    </section>
  )
}

function PlanningIntro({
  opening,
  references,
  holidays
}: {
  opening: Opening
  references: CampaignPageData['references']
  holidays: string[]
}) {
  const reply = useContext(CampaignReplyContext)
  const [date, setDate] = useState(opening.date)
  const [kind, setKind] = useState(
    opening.purpose ??
      (opening.mode === 'sequence' ? 'Product drop' : 'Let GROS recommend')
  )
  const [channel, setChannel] = useState('Let GROS recommend')
  const [direction, setDirection] = useState(
    opening.reference ? 'I’ll choose each design' : 'GROS picks references'
  )
  const [reference, setReference] = useState(opening.reference ?? '')
  const [brief, setBrief] = useState('')
  return (
    <form
      className="campaign-chat-card"
      onSubmit={(e) => {
        e.preventDefault()
        reply?.(
          `Plan ${opening.mode === 'sequence' ? `a campaign sequence around ${date}` : `one campaign on ${date}`} with me in this conversation. Campaign purpose: ${kind}. Format: ${channel}. Creative direction: ${direction}.${reference ? ` My chosen authorized reference: ${reference}. Read its layout with the inspiration tool and adapt the design to our brand.` : ''}${brief.trim() ? `\nMy brief: ${brief.trim()}` : ''}\nSaved calendar opportunities: ${holidays.join('; ') || 'Read the holiday calendar tool.'}\nInvestigate our real brand, products, approved offers, competitor/library emails, existing sends and audiences. ${opening.mode === 'sequence' ? 'Ask for the product, launch details, offer, audience, dates and assets you still need before writing the full preparation, launch and follow-up plan.' : 'Ask only for necessary missing choices, then show a dated plan.'} Use inline campaignUi selectors and plan cards. Save the complete plan and creative work. No scheduling or sending.${audienceContext(opening.audience)}`
        )
      }}
    >
      {opening.mode === 'single' && !opening.reference ? (
        <>
          <label className="campaign-setup-brief">
            What do you want to send?
            <textarea
              className="campaign-input"
              rows={3}
              maxLength={1500}
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
            />
          </label>
          <div
            className="campaign-search-suggestions"
            aria-label="Message ideas"
          >
            {[
              'Gift cards',
              'A sale',
              'New product',
              'Back in stock',
              'Holiday message'
            ].map((idea) => (
              <button
                type="button"
                key={idea}
                aria-pressed={brief === idea}
                onClick={() => setBrief(idea)}
              >
                {idea}
              </button>
            ))}
          </div>
        </>
      ) : null}
      <div className="campaign-fields">
        <label>
          <span>
            {opening.mode === 'sequence' ? 'Launch date' : 'Send date'}
          </span>
          <input
            className="campaign-input"
            type="date"
            value={date}
            required
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <label>
          <span>
            {opening.mode === 'sequence'
              ? 'What are you launching?'
              : 'Campaign purpose'}
          </span>
          <select
            className="campaign-input"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          >
            {(opening.mode === 'sequence'
              ? [
                  'Product drop',
                  'Restock',
                  'Collection launch',
                  'Sale or event',
                  'Holiday promotion',
                  'Brand moment'
                ]
              : [
                  'Let GROS recommend',
                  'New arrival',
                  'Bestseller',
                  'Story or education',
                  'Holiday campaign',
                  'Offer'
                ]
            ).map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Format</span>
          <select
            className="campaign-input"
            value={channel}
            onChange={(e) => setChannel(e.target.value)}
          >
            {[
              'Let GROS recommend',
              'Designed email',
              'Text email',
              'SMS',
              'Email and SMS'
            ].map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Creative direction</span>
          <select
            className="campaign-input"
            value={direction}
            onChange={(e) => setDirection(e.target.value)}
          >
            {[
              'GROS picks references',
              'Create from brand guidelines',
              'I’ll choose each design'
            ].map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        </label>
      </div>
      {direction === 'I’ll choose each design' ? (
        <>
          {reference ? (
            <p className="campaign-reference-note">
              Your chosen library design is attached. GROS will adapt it to your
              brand.
            </p>
          ) : null}
          <div
            className="campaign-reference-grid"
            aria-label="Choose a library reference"
          >
            {references.length ? (
              references.map((r) => (
                <button
                  type="button"
                  key={r.id}
                  className={reference === r.id ? 'is-selected' : ''}
                  aria-pressed={reference === r.id}
                  onClick={() => setReference(r.id)}
                >
                  <CampaignPreview
                    title={r.subject}
                    channel="email_design"
                    html={r.html}
                    text={null}
                  />
                  <span>{r.subject}</span>
                </button>
              ))
            ) : !reference ? (
              <p>
                No followed-brand references are available yet. GROS can help
                find a direction from your brand guidelines.
              </p>
            ) : null}
          </div>
        </>
      ) : null}
      <button type="submit" className="campaign-button">
        Plan with GROS <ArrowRight size={18} />
      </button>
    </form>
  )
}
