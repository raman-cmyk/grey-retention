'use client'
import { useContext, useState, type ReactNode } from 'react'
import { Check, Search, X } from 'lucide-react'
import type { AudienceIntent } from '@/features/audiences/campaign-intent'
import type { ClosedDays } from '@/features/holidays/closed-days'
import { campaignIcon } from './chat-ui'
import { formatLabel } from './contracts'
import type { CampaignPageData } from './data'
import {
  neededLog,
  nextQuestion,
  noAnswers,
  offersFor,
  questionText,
  sendQuestions,
  usableAnswers,
  type SendAnswers,
  type SendLine
} from './send-brief'
import { SendChat, type SendStore, type SendTalk } from './send-chat'
import {
  firstDay,
  holidayDay,
  sendableFrom,
  saysRemove,
  sequenceAsk,
  setupBrief,
  tooSoon
} from './sequence-questions'
import { designScore } from './design-model'
import { CampaignPreview } from './preview'
import { CampaignReplyContext } from './reply-context'
import {
  addDays,
  datePlan,
  findPlaybook,
  intensities,
  mix,
  playbookCategories,
  playbooks,
  touchpointsFor,
  type DatedTouchpoint,
  type Intensity,
  type Playbook,
  type PlaybookCategory
} from './playbooks'
import { sequenceBrief } from './sequence-brief'
import { SequenceCardFace } from './sequence-card'
import {
  sampleBrand,
  searchCards,
  sequenceShelf,
  type CardBrand,
  type SequenceShelf
} from './sequence-cards'

type Filter = PlaybookCategory | 'popular' | 'all'
const filters: { id: Filter; name: string }[] = [
  { id: 'all', name: 'All' },
  { id: 'popular', name: 'Popular' },
  ...playbookCategories
]

const dayLabel = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', {
    ...options,
    timeZone: 'UTC'
  })
const shortDate = (day: string) =>
  dayLabel(day, { weekday: 'short', day: 'numeric' })
const relative = (d: number) =>
  d === 0 ? 'Day 0' : d < 0 ? `Day −${-d}` : `Day +${d}`
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * The sequence cards: the first four with a search and See all, or every one
 * with its category tabs (SEQ-CARDS: the same cards as on Campaigns).
 */
export function PlaybookPicker({
  onPick,
  selected,
  label = 'Sequences',
  compact = false,
  title,
  cards,
  brand
}: {
  onPick: (playbook: Playbook) => void
  selected?: string
  label?: string
  compact?: boolean
  /** Shown on the same line as the search, to leave room for the cards. */
  title?: ReactNode
  cards: SequenceShelf
  brand: CardBrand
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [browse, setBrowse] = useState(!compact)
  // A sequence opened from a search stands first, so its card is in view.
  const [opened] = useState(() =>
    cards.first.some((c) => c.id === selected)
      ? undefined
      : cards.cards.find((c) => c.id === selected)
  )
  const first = opened ? [opened, ...cards.first.slice(0, -1)] : cards.first
  const results =
    query.trim() || browse ? searchCards(cards.cards, query, filter) : first
  return (
    <div className="sequence-picker">
      <div className="sequence-picker-controls">
        {title}
        <label className="sequence-search">
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            value={query}
            placeholder="Search sequences"
            aria-label="Search sequences"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        {browse ? (
          <div
            className="sequence-tabs"
            role="group"
            aria-label="Sequence type"
          >
            {filters.map((f) => (
              <button
                type="button"
                key={f.id}
                aria-pressed={!query && filter === f.id}
                onClick={() => {
                  setQuery('')
                  setFilter(f.id)
                }}
              >
                {f.name}
              </button>
            ))}
          </div>
        ) : (
          <button
            className="campaign-shelf-link"
            type="button"
            onClick={() => setBrowse(true)}
          >
            See all {cards.cards.length}
          </button>
        )}
      </div>
      {results.length ? (
        <ul className="sequence-cards" aria-label={label}>
          {results.map((card, index) => (
            <li key={card.id}>
              <button
                type="button"
                className="sequence-card"
                data-theme={card.theme}
                aria-label={card.name}
                aria-describedby={`sequence-size-${card.id}`}
                aria-pressed={selected ? selected === card.id : undefined}
                onClick={() => {
                  const playbook = findPlaybook(card.id)
                  if (playbook) onPick(playbook)
                }}
              >
                <SequenceCardFace
                  card={card}
                  brand={brand}
                  start={index}
                  metaId={`sequence-size-${card.id}`}
                  chosen={selected === card.id}
                />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sequence-empty">
          No sequence matches “{query}”. Try another word, or plan one campaign
          with GROS.
        </p>
      )}
    </div>
  )
}

type Step = 'sequence' | 'intensity' | 'dates' | 'designs' | 'review'
export type SequenceSetupChoices = Pick<
  import('./setup-contract').SetupInput,
  | 'title'
  | 'date'
  | 'time'
  | 'brief'
  | 'playbook'
  | 'intensity'
  | 'references'
  | 'productIds'
  | 'offerCode'
  | 'audience'
  | 'skipped'
>
const stepNames: Record<Step, string> = {
  sequence: 'Pick',
  intensity: 'Intensity',
  dates: 'Info',
  designs: 'Designs',
  review: 'Review'
}

export function SequencePlanner({
  purpose,
  date,
  today,
  closed,
  references,
  holidays,
  audience,
  onSetup,
  onClose,
  cards = sequenceShelf(),
  brand = sampleBrand,
  showAll = false
}: {
  cards?: SequenceShelf
  brand?: CardBrand
  /** Opened from See all: every card at once, not the first four. */
  showAll?: boolean
  purpose?: string
  date: string
  today: string
  /** GROS-SMART-011: days the suggested dates stay away from. */
  closed?: ClosedDays[] | null
  references: CampaignPageData['references']
  holidays: string[]
  audience?: AudienceIntent
  onSetup?: (choices: SequenceSetupChoices) => void
  onClose?: () => void
}) {
  const reply = useContext(CampaignReplyContext)
  const visible = (id?: string) => cards.cards.some((c) => c.id === id)
  const asked = findPlaybook(purpose)
  // A sequence hidden by the admin is never picked for the owner.
  const initial = visible(asked?.id) ? asked : findPlaybook(cards.first[0]?.id)
  const [playbook, setPlaybook] = useState<Playbook>(initial ?? playbooks[0])
  const [step, setStep] = useState<Step>('sequence')
  const [intensity, setIntensity] = useState<Intensity>('balanced')
  const newTalk: SendTalk = {
    step: 1,
    answers: { ...noAnswers, audience: audience?.segmentId ?? '' },
    products: [],
    // He came from this group, so GROS does not ask who gets it.
    log: audience?.segmentId ? [{ answer: 'audience' }] : [],
    chat: null,
    ask: null,
    rewrite: null
  }
  /** CAMP-SEQ-CHAT-001: the owner's answers to GROS in Info. */
  const [talk, setTalk] = useState(newTalk)
  const [store, setStore] = useState<SendStore | null>(null)
  // Staff can't read the store here: they plan on in the GROS chat.
  const [time, setTime] = useState('10:00')
  const [launchBrief, setLaunchBrief] = useState('')
  /** CAMP-SEQ-CHAT-002: he chose to go on without the messages that are too late. */
  const [kept, setKept] = useState('')
  const from = sendableFrom(today, talk.answers.time, store?.timezone)
  const anchor =
    talk.answers.date ??
    holidayDay(playbook, today) ??
    firstDay(playbook, date, from, closed)
  const [picks, setPicks] = useState<Record<number, string | undefined>>({})
  const [active, setActive] = useState<number | null>(null)
  const [manualDesign, setManualDesign] = useState(false)
  const touchpoints = touchpointsFor(playbook, intensity)
  const plan = datePlan(touchpoints, anchor, from)
  const live = plan.filter((tp) => !tp.past && !tp.needsNonOpeners)
  const counts = mix(live)
  const given: SendAnswers = {
    ...talk.answers,
    date: anchor,
    who: talk.answers.who ?? (audience?.segmentId ? undefined : audience?.name),
    sequence: sequenceAsk(playbook, live)
  }
  const answers = store
    ? usableAnswers(given, { ...store, offers: offersFor(store.offers, given) })
    : given
  const log = neededLog(talk.log, answers)
  const dated = log.some((l) => 'answer' in l && l.answer === 'date')
  const soon = dated ? tooSoon(playbook, plan, anchor, from, closed) : null
  /** What GROS tells him about his day, until he changed it or removed messages. */
  const early = soon && soon.key !== kept ? soon : null
  if (kept && soon?.key !== kept) setKept('')
  // The chat keeps what GROS told him and what he chose.
  const moveDay = (asked: string, day: string, done: string) =>
    setTalk((t) => ({
      ...t,
      answers: { ...t.answers, date: day },
      log: [
        ...t.log.flatMap((line): SendLine[] =>
          !('answer' in line) || line.answer !== 'date'
            ? [line]
            : line.heard
              ? []
              : [
                  {
                    from: 'gros',
                    text: line.asked ?? questionText('date', answers)
                  },
                  {
                    from: 'you',
                    text: `${dayLabel(anchor, { weekday: 'long', month: 'long', day: 'numeric' })}, ${answers.time}`,
                    quick: true
                  }
                ]
        ),
        { answer: 'date', asked },
        { from: 'gros', text: done }
      ]
    }))
  const removeLate = (asked: string, label: string, done: string) => {
    setKept(early!.key)
    setTalk((t) => ({
      ...t,
      log: [
        ...t.log,
        { from: 'gros', text: asked },
        { from: 'you', text: label, quick: true },
        { from: 'gros', text: done }
      ]
    }))
  }
  /** Something is still open in the chat: Next waits. */
  const open =
    !!onSetup &&
    (!store || !!talk.ask || !!early || !!nextQuestion(log, answers))
  const told = {
    products: (store?.products ?? talk.products)
      .filter(({ id }) => answers.productIds.includes(id))
      .map(({ title }) => title)
      .join(', '),
    audience: store?.audiences.find(({ id }) => id === answers.audience)?.label
  }
  const showsProducts = !!answers.sequence?.questions.includes('products')
  /** What the panel on the right shows, as his answers come in. */
  const facts = sendQuestions
    .filter(
      (question) =>
        answers.sequence!.questions.includes(question) ||
        // A code he typed himself always shows.
        (question === 'offer' && !!answers.offer)
    )
    .map((question) => {
      const said =
        question === 'offer' && answers.offer
          ? true
          : log.some((l) => 'answer' in l && l.answer === question)
      const value = {
        topic: '',
        products: told.products,
        offer: answers.offer ?? 'No code',
        message: answers.message.trim() || 'Nothing special',
        audience: told.audience ?? audience?.name,
        date: `${dayLabel(anchor, { weekday: 'short', month: 'short', day: 'numeric' })} · ${answers.time}`
      }[question]
      return {
        question,
        label: {
          topic: '',
          products: 'Products',
          offer: 'Code',
          message: 'Details',
          audience: 'Who',
          date: playbook.anchor
        }[question],
        value: said && value ? value : null
      }
    })
  const designed = plan
    .map((tp, i) => ({ tp, i }))
    .filter(({ tp }) => tp.channel === 'email_design' && !tp.past)
  const appliedPicks = { ...picks }
  const used = new Set(Object.values(picks))
  for (const { i, tp } of designed) {
    if (appliedPicks[i]) continue
    const ranked = references
      .filter((r) => r.html)
      .map((r) => ({
        id: r.id,
        score: designScore(`${playbook.name} ${tp.title}`, r.subject ?? '', '')
      }))
      .sort((a, b) => b.score - a.score)
    const next = ranked.find((r) => !used.has(r.id)) ?? ranked[0]
    if (next) {
      appliedPicks[i] = next.id
      used.add(next.id)
    }
  }
  const pastCount = plan.filter((tp) => tp.past && !tp.needsNonOpeners).length
  const hasDesigns = designed.length > 0
  const order: Step[] = [
    'sequence',
    'intensity',
    'dates',
    ...(hasDesigns ? (['designs'] as Step[]) : []),
    'review'
  ]
  const at = order.indexOf(step)
  const go = (s: Step) => {
    setStep(s)
    if (s === 'designs' && active === null && designed[0])
      setActive(designed[0].i)
  }
  const choosePlaybook = (p: Playbook) => {
    setPlaybook(p)
    setPicks({})
    setActive(null)
    if (p.id === playbook.id) return
    setKept('')
    // Another sequence asks other questions. Only who gets it stays answered;
    // the products stay ticked on the card.
    setTalk((t) => ({
      ...newTalk,
      chat: t.chat,
      answers: {
        ...newTalk.answers,
        audience: t.answers.audience,
        productIds: t.answers.productIds,
        time: t.answers.time
      },
      log: t.log.filter((l) => 'answer' in l && l.answer === 'audience')
    }))
  }
  const referenceName = (id?: string) =>
    references.find((r) => r.id === id)?.subject

  function submit() {
    reply?.(
      `Help me plan a ${playbook.name} sequence for ${anchor}.`,
      [
        `Preferred send time: ${time} in the store’s timezone.`,
        launchBrief.trim() ? `Launch details: ${launchBrief.trim()}` : '',
        sequenceBrief({
          playbook,
          intensity,
          anchorDate: anchor,
          touchpoints: plan,
          references: appliedPicks,
          holidays,
          audience
        })
      ]
        .filter(Boolean)
        .join('\n')
    )
  }

  function saveSequence() {
    // A send time passed while he chose designs: GROS asks first.
    if (early) return go('dates')
    onSetup?.({
      title: playbook.name,
      date: anchor,
      time: answers.time,
      // The setup needs a line to go on; he can change it there.
      brief: setupBrief(
        answers.sequence!,
        answers.message,
        answers.offer,
        told.products
      ),
      productIds: showsProducts ? answers.productIds : [],
      offerCode: answers.offer ?? null,
      audience: answers.audience,
      playbook: playbook.id,
      intensity,
      references: Object.fromEntries(
        designed.flatMap(({ i }) =>
          appliedPicks[i] ? [[String(i), appliedPicks[i]!]] : []
        )
      ),
      skipped: plan.flatMap((tp, index) =>
        tp.past || tp.needsNonOpeners ? [index] : []
      )
    })
  }

  if (step === 'review')
    return (
      <SequenceReview
        counts={counts}
        messages={live}
        onBack={() => go(hasDesigns ? 'designs' : 'dates')}
        onClose={onClose}
        onConfirm={onSetup ? saveSequence : reply ? submit : undefined}
      />
    )
  return (
    <div className={`sequence-planner sequence-at-${step}`}>
      <header className="sequence-header">
        <nav className="sequence-steps" aria-label="Sequence steps">
          {order.slice(0, -1).map((s, i) => (
            <button
              type="button"
              key={s}
              aria-current={s === step ? 'step' : undefined}
              disabled={i > at}
              onClick={() => go(s)}
            >
              {i < at ? <Check size={14} aria-hidden="true" /> : null}
              {stepNames[s]}
            </button>
          ))}
        </nav>
        {onClose ? (
          <button
            type="button"
            className="campaign-icon-button"
            aria-label="Close campaign planner"
            onClick={onClose}
          >
            <X size={22} />
          </button>
        ) : null}
      </header>
      <div className="sequence-body">
        <section className="sequence-main" aria-label={stepNames[step]}>
          {step === 'sequence' ? (
            <>
              <PlaybookPicker
                title={<h3 className="sequence-title">Pick a sequence</h3>}
                compact={!showAll}
                cards={cards}
                brand={brand}
                selected={playbook.id}
                onPick={choosePlaybook}
                label="Choose a sequence"
              />
            </>
          ) : null}

          {step === 'intensity' ? (
            <>
              <h3 className="sequence-title">How many messages?</h3>
              <p className="sequence-note">
                It’s the same launch either way. Pick how often your customers
                hear about it.
              </p>
              <div
                className="sequence-levels"
                role="radiogroup"
                aria-label="Intensity"
              >
                {intensities.map((level) => {
                  const list = touchpointsFor(playbook, level.id)
                  const c = mix(list)
                  return (
                    <button
                      type="button"
                      role="radio"
                      key={level.id}
                      aria-checked={intensity === level.id}
                      onClick={() => setIntensity(level.id)}
                    >
                      <span className="sequence-level-name">{level.name}</span>
                      <span className="sequence-level-mix">
                        {plural(list.length, 'message')} ·{' '}
                        {plural(c.email_design + c.email_text, 'email')},{' '}
                        {c.sms} SMS
                      </span>
                      <span className="sequence-level-note">{level.note}</span>
                    </button>
                  )
                })}
              </div>
            </>
          ) : null}

          {step === 'dates' && onSetup ? (
            <>
              <h3 className="sr-only">Tell GROS about it</h3>
              <SendChat
                talk={talk}
                answers={given}
                today={today}
                asked={audience?.name}
                change={(update) => setTalk((t) => ({ ...t, ...update(t) }))}
                restart={() => {
                  setKept('')
                  setTalk(newTalk)
                }}
                onStore={setStore}
                notice={
                  early
                    ? {
                        text: early.text,
                        choices: [
                          ...(early.later
                            ? [
                                {
                                  label: early.later.label,
                                  choose: () =>
                                    moveDay(
                                      early.text,
                                      early.later!.date,
                                      early.later!.done
                                    )
                                }
                              ]
                            : []),
                          ...(early.keep
                            ? [
                                {
                                  label: early.keep.label,
                                  says: saysRemove,
                                  choose: () =>
                                    removeLate(
                                      early.text,
                                      early.keep!.label,
                                      early.keep!.done
                                    )
                                }
                              ]
                            : [])
                        ]
                      }
                    : undefined
                }
                done="I have everything I need. Go on when you’re ready."
              />
            </>
          ) : null}
          {step === 'dates' && !onSetup ? (
            <>
              <h3 className="sequence-title">Tell GROS about it</h3>
              <div className="sequence-info-date">
                <label>
                  <span>{playbook.anchor}</span>
                  <input
                    className="campaign-input"
                    type="date"
                    value={anchor}
                    min={today}
                    onChange={(e) => {
                      const day = e.target.value
                      if (day)
                        setTalk((t) => ({
                          ...t,
                          answers: { ...t.answers, date: day },
                          log: [{ answer: 'date' }]
                        }))
                    }}
                  />
                </label>
                <label>
                  <span>Time</span>
                  <input
                    className="campaign-input"
                    type="time"
                    value={time}
                    onChange={(e) => {
                      if (e.target.value) setTime(e.target.value)
                    }}
                  />
                </label>
              </div>
              <label className="sequence-info-brief">
                <span>Launch details</span>
                <textarea
                  className="campaign-input"
                  rows={4}
                  maxLength={onSetup ? 300 : 1250}
                  value={launchBrief}
                  onChange={(e) => setLaunchBrief(e.target.value)}
                  placeholder="Price, offer, audience or story…"
                />
              </label>
            </>
          ) : null}

          {step === 'designs' ? (
            <>
              <h3 className="sequence-title">Steal a design</h3>
              <p className="sequence-note">
                Pick the designs yourself, or let GROS pick them.
              </p>
              <div
                className="campaign-view-toggle sequence-design-toggle"
                role="group"
                aria-label="Who picks the designs"
              >
                <button
                  type="button"
                  aria-pressed={!manualDesign}
                  onClick={() => {
                    setManualDesign(false)
                    setPicks({})
                  }}
                >
                  GROS picks for me
                </button>
                <button
                  type="button"
                  aria-pressed={manualDesign}
                  onClick={() => setManualDesign(true)}
                >
                  I’ll pick
                </button>
              </div>
              {manualDesign ? (
                <>
                  <ul className="sequence-design-rows">
                    {designed.map(({ tp, i }) => (
                      <li key={i}>
                        <button
                          type="button"
                          aria-pressed={active === i}
                          onClick={() => setActive(i)}
                        >
                          <span>
                            <strong>{tp.title}</strong>
                            <span>
                              {shortDate(tp.date)} · {relative(tp.day)}
                            </span>
                          </span>
                          <span className="sequence-design-choice">
                            {picks[i]
                              ? referenceName(picks[i])
                              : referenceName(appliedPicks[i])
                                ? `GROS pick · ${referenceName(appliedPicks[i])}`
                                : 'Build from your brand'}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {active !== null ? (
                    references.length ? (
                      <>
                        <div className="sequence-design-actions">
                          <button
                            type="button"
                            className="campaign-text-button"
                            onClick={() =>
                              setPicks((p) => ({ ...p, [active]: undefined }))
                            }
                          >
                            Let GROS pick
                          </button>
                          {picks[active] && designed.length > 1 ? (
                            <button
                              type="button"
                              className="campaign-text-button"
                              onClick={() =>
                                setPicks(
                                  Object.fromEntries(
                                    designed.map(({ i }) => [i, picks[active]])
                                  )
                                )
                              }
                            >
                              Use for every designed email
                            </button>
                          ) : null}
                        </div>
                        <div
                          className="campaign-reference-grid"
                          aria-label={`Design for ${plan[active]?.title ?? 'email'}`}
                        >
                          {references.map((r) => (
                            <button
                              type="button"
                              key={r.id}
                              className={
                                picks[active] === r.id ? 'is-selected' : ''
                              }
                              aria-pressed={picks[active] === r.id}
                              onClick={() =>
                                setPicks((p) => ({ ...p, [active]: r.id }))
                              }
                            >
                              <CampaignPreview
                                title={r.subject}
                                channel="email_design"
                                html={r.html}
                                text={null}
                              />
                              <span>{r.subject}</span>
                            </button>
                          ))}
                        </div>
                      </>
                    ) : (
                      <p className="sequence-note">
                        No followed-brand designs yet. GROS will design these
                        from your brand.
                      </p>
                    )
                  ) : null}
                </>
              ) : (
                <div className="sequence-auto-design">
                  <h4>GROS picks a design for each email</h4>
                  <ul>
                    <li>From the followed brands in your niche</li>
                    <li>
                      A different look for each email where your library allows
                      it
                    </li>
                    <li>Your colors, your products, your voice</li>
                  </ul>
                  <p>You can still swap any design from the calendar.</p>
                </div>
              )}
            </>
          ) : null}
        </section>

        <aside className="sequence-summary" aria-label="Your sequence">
          <h3>{step === 'dates' ? 'Info needed' : 'Your launch'}</h3>
          <p>
            <strong>
              {told.products && at > order.indexOf('dates')
                ? `${told.products} · `
                : ''}
              {cards.cards.find((c) => c.id === playbook.id)?.name ??
                playbook.name}
            </strong>
          </p>
          <p>
            {intensities.find((l) => l.id === intensity)?.name} ·{' '}
            {plural(live.length, 'message')}
            {soon && !early && onSetup ? ` · ${pastCount} removed` : ''}
          </p>
          {step === 'dates' ? (
            <>
              {onSetup ? (
                <dl className="sequence-locked">
                  {facts.map(({ question, label, value }) => (
                    <div key={question}>
                      <dt>{label}</dt>
                      <dd className={value ? undefined : 'is-open'}>
                        {value ?? 'Not yet'}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              {pastCount && !onSetup ? (
                <p className="sequence-warning" role="status">
                  {plural(pastCount, 'touchpoint')} would land before today and
                  will be skipped. Pick a later date to keep{' '}
                  {pastCount === 1 ? 'it' : 'them'}.
                </p>
              ) : null}
            </>
          ) : (
            <ol>
              {plan.map((tp, i) => {
                const Icon = campaignIcon[tp.channel]
                return (
                  <li
                    key={i}
                    className={`${tp.day === 0 ? 'is-anchor' : ''} ${tp.past ? 'is-past' : ''}`}
                  >
                    <span className="sequence-when">
                      <strong>
                        {step === 'sequence' || step === 'intensity'
                          ? tp.day === 0
                            ? playbook.anchor
                            : `${plural(Math.abs(tp.day), 'day')} ${tp.day < 0 ? 'before' : 'after'}`
                          : shortDate(tp.date)}
                      </strong>
                    </span>
                    <span className={`sequence-icon icon-${tp.channel}`}>
                      <Icon size={16} aria-hidden="true" />
                    </span>
                    <span className="sequence-what">
                      <strong>{tp.title}</strong>
                      <span>
                        {tp.past
                          ? 'Skipped · date has passed'
                          : formatLabel[tp.channel]}
                      </span>
                    </span>
                  </li>
                )
              })}
            </ol>
          )}
        </aside>
      </div>
      <footer className="sequence-footer campaign-modal-footer">
        <button
          type="button"
          className="campaign-button"
          disabled={step === 'dates' && (!live.length || open)}
          onClick={() => go(order[at + 1]!)}
        >
          Next
        </button>
      </footer>
    </div>
  )
}

function SequenceReview({
  counts,
  messages,
  onBack,
  onClose,
  onConfirm
}: {
  counts: ReturnType<typeof mix>
  messages: DatedTouchpoint[]
  onBack: () => void
  onClose?: () => void
  onConfirm?: () => void
}) {
  const scheduled = new Map<string, DatedTouchpoint[]>()
  for (const message of messages) {
    const day = scheduled.get(message.date) ?? []
    day.push(message)
    scheduled.set(message.date, day)
  }
  const dates = [...scheduled.keys()]
  const first = dates[0]
  const last = dates.at(-1)
  const days: string[] = []
  if (first && last) {
    for (let day = first; day <= last; day = addDays(day, 1)) days.push(day)
  }
  const summary = [
    counts.email_design ? `${counts.email_design} designed` : '',
    counts.sms ? `${counts.sms} SMS` : '',
    counts.email_text ? `${counts.email_text} text` : ''
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <section
      className="sequence-launch-review"
      aria-labelledby="sequence-launch-title"
    >
      <header className="campaign-dialog-header">
        <h3 id="sequence-launch-title">Set up the launch</h3>
        {onClose ? (
          <button
            className="campaign-icon-button"
            type="button"
            aria-label="Close campaign planner"
            onClick={onClose}
          >
            <X size={22} aria-hidden="true" />
          </button>
        ) : null}
      </header>
      <p className="sequence-launch-count">
        <strong>{plural(messages.length, 'message')}</strong>
        {summary ? <span>{summary}</span> : null}
      </p>
      <ol
        className="sequence-launch-days"
        aria-label="Sequence calendar"
        tabIndex={0}
      >
        {days.map((day) => (
          <li key={day}>
            <time dateTime={day}>
              {dayLabel(day, { weekday: 'short' })}{' '}
              <strong>{Number(day.slice(-2))}</strong>
            </time>
            {scheduled.get(day)?.map((message) => (
              <span key={message.title} className="sequence-launch-message">
                {message.title}
                <small>{formatLabel[message.channel]}</small>
              </span>
            ))}
          </li>
        ))}
      </ol>
      <p>
        Review the dates and messages before setting up your campaign drafts.
      </p>
      <footer className="campaign-modal-footer">
        <button type="button" className="campaign-text-button" onClick={onBack}>
          Back
        </button>
        <button
          type="button"
          className="campaign-button"
          onClick={onConfirm}
          disabled={!messages.length || !onConfirm}
        >
          Set it up
        </button>
      </footer>
    </section>
  )
}
