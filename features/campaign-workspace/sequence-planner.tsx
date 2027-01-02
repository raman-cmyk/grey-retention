'use client'
import { useContext, useEffect, useState, type ReactNode } from 'react'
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
  reopened,
  sendQuestions,
  usableAnswers,
  type SendAnswers,
  type SendLine,
  type SendQuestion
} from './send-brief'
import { SendChat, type SendStore, type SendTalk } from './send-chat'
import {
  firstDay,
  holidayDay,
  sendableFrom,
  saysRemove,
  sequenceAsk,
  changeMessages,
  setupBrief,
  tooSoon
} from './sequence-questions'
import { pickDesigns, type SequenceDesigns } from './design-model'
import { SequenceDesignGrid, type SequenceDesign } from './sequence-design-grid'
import { sequenceDesigns } from './sequence-designs'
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
/** One message, also when another intensity adds or drops some around it. */
const messageKey = ({ day, title }: { day: number; title: string }) =>
  `${day}:${title}`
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
  | 'audienceProposal'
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
  country,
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
  /** Where the store sells: a holiday brings its own date from there. */
  country?: string
  audience?: AudienceIntent
  onSetup?: (choices: SequenceSetupChoices, designs: SequenceDesign[]) => void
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
  const newTalk = (p: Playbook): SendTalk => ({
    step: 1,
    answers: { ...noAnswers, audience: audience?.segmentId ?? '' },
    products: [],
    // He came from this group, so GROS does not ask who gets it.
    log: [
      ...(audience?.segmentId ? [{ answer: 'audience' as const }] : []),
      // A holiday has its own day: GROS knows it, he can still change it.
      ...(onSetup && holidayDay(p, today, country)
        ? [{ answer: 'date' as const, heard: true as const }]
        : [])
    ],
    chat: null,
    ask: null,
    rewrite: null
  })
  /** CAMP-SEQ-CHAT-001: the owner's answers to GROS in Info. */
  const [talk, setTalk] = useState(() => newTalk(playbook))
  const [store, setStore] = useState<SendStore | null>(null)
  // Staff can't read the store here: they plan on in the GROS chat.
  const [time, setTime] = useState('10:00')
  const [launchBrief, setLaunchBrief] = useState('')
  /** CAMP-SEQ-CHAT-002: he chose to go on without the messages that are too late. */
  const [kept, setKept] = useState('')
  const from = sendableFrom(today, talk.answers.time, store?.timezone)
  const anchor =
    talk.answers.date ??
    holidayDay(playbook, today, country) ??
    firstDay(playbook, date, from, closed)
  const [picks, setPicks] = useState<Record<number, string | undefined>>({})
  const [active, setActive] = useState<number | null>(null)
  const [manualDesign, setManualDesign] = useState(false)
  /** CAMP-SEQ-PLAN-001: messages he took out of the plan himself. */
  const [removed, setRemoved] = useState<string[]>([])
  /** He is changing the finished plan with GROS. */
  const [fixing, setFixing] = useState<false | 'ask' | 'remove'>(false)
  const [library, setLibrary] = useState<
    (SequenceDesigns & { of: string }) | null
  >(null)
  /** Designs he found with the search, so a chosen one keeps its name. */
  const [searched, setSearched] = useState<SequenceDesign[]>([])
  const touchpoints = touchpointsFor(playbook, intensity)
  const plan = datePlan(touchpoints, anchor, from).map((tp) => ({
    ...tp,
    removed: removed.includes(messageKey(tp))
  }))
  const live = plan.filter(
    (tp) => !tp.past && !tp.needsNonOpeners && !tp.removed
  )
  const messagesOf = (dated: typeof plan) =>
    dated
      .filter((tp) => !tp.needsNonOpeners)
      .map((tp) => ({
        title: tp.title,
        channel: tp.channel,
        out: !tp.past && !tp.removed,
        late: tp.past,
        removed: tp.removed
      }))
  const messages = messagesOf(plan)
  const counts = mix(live)
  const given: SendAnswers = {
    ...talk.answers,
    date: anchor,
    who: talk.answers.who ?? (audience?.segmentId ? undefined : audience?.name),
    sequence: sequenceAsk(playbook, live, messages)
  }
  const answers = store
    ? usableAnswers(given, { ...store, offers: offersFor(store.offers, given) })
    : given
  const log = neededLog(talk.log, answers)
  const dated = log.some((l) => 'answer' in l && l.answer === 'date')
  const soon = dated
    ? tooSoon(
        playbook,
        plan.filter((tp) => !tp.removed),
        anchor,
        from,
        closed,
        country
      )
    : null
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
  /** Takes messages out of the plan or back in, and says what was done. */
  const changePlan = (
    asked: { remove: string[]; back: string[] },
    moved?: SendAnswers
  ) => {
    const day = moved?.date ?? anchor
    const first = moved
      ? sendableFrom(today, moved.time, store?.timezone)
      : from
    const done = changeMessages(
      messagesOf(
        datePlan(touchpoints, day, first).map((tp, i) => ({
          ...tp,
          removed: plan[i]!.removed
        }))
      ),
      asked
    )
    const keys = (titles: string[]) =>
      plan.filter((tp) => titles.includes(tp.title)).map(messageKey)
    const back = keys(done.back)
    if (done.remove.length || back.length)
      setRemoved((all) => [
        ...all.filter((key) => !back.includes(key)),
        ...keys(done.remove)
      ])
    return done.text
  }
  const press = (
    label: string,
    asked: { remove: string[]; back: string[] }
  ) => {
    const text = changePlan(asked)
    setFixing('ask')
    setTalk((t) => ({
      ...t,
      log: [
        ...t.log,
        { from: 'you', text: label, quick: true },
        { from: 'gros', text }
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
    .filter(
      ({ tp }) => tp.channel === 'email_design' && !tp.past && !tp.removed
    )
  const needsLibrary = designed.length > 0 && step !== 'sequence'
  const found = library?.of === playbook.id ? library : null
  // Read while he answers GROS, so the designs are there when he gets to them.
  useEffect(() => {
    if (!needsLibrary || found) return
    let live = true
    const of = playbook.id
    sequenceDesigns(of).then(
      (read) => live && setLibrary({ ...read, of }),
      // The brands he follows are on the page already.
      () => live && setLibrary({ found: [], pack: null, of })
    )
    return () => {
      live = false
    }
  }, [needsLibrary, found, playbook.id])
  const designs: SequenceDesign[] = [
    ...(found?.found ?? []).map((d) => ({ ...d, picture: null })),
    ...references
      .filter((r) => r.html && !found?.found.some(({ id }) => id === r.id))
      .map((r) => ({
        id: r.id,
        subject: r.subject || 'Email design',
        source: '',
        html: r.html,
        picture: null
      })),
    ...(found?.pack?.emails ?? []).map((email) => ({
      id: email.id,
      subject: email.title,
      source: 'Your design pack',
      html: null,
      picture: email
    }))
  ]
  const known = [
    ...designs,
    ...searched.filter(({ id }) => !designs.some((d) => d.id === id))
  ]
  const chosen = Object.fromEntries(
    designed.flatMap(({ i }) => (picks[i] ? [[i, picks[i]]] : []))
  )
  const appliedPicks: Record<number, string | undefined> = {
    ...pickDesigns(
      designed
        .filter(({ i }) => !picks[i])
        .map(({ i, tp }) => ({
          key: i,
          about: `${playbook.name} ${tp.title}`
        })),
      found ?? { found: [], pack: null },
      references,
      Object.values(chosen)
    ),
    ...chosen
  }
  const pastCount = plan.filter(
    (tp) => tp.past && !tp.needsNonOpeners && !tp.removed
  ).length
  const removedCount =
    plan.filter((tp) => tp.removed && !tp.needsNonOpeners).length +
    (soon && !early ? pastCount : 0)
  const hasDesigns = designed.length > 0
  const order: Step[] = [
    'sequence',
    'intensity',
    'dates',
    ...(hasDesigns ? (['designs'] as Step[]) : []),
    'review'
  ]
  // The last designed email can be removed while he is at Designs.
  const at =
    step === 'designs' && !hasDesigns
      ? order.indexOf('dates')
      : order.indexOf(step)
  const go = (s: Step) => {
    setFixing(false)
    setStep(s)
  }
  /** The email he is choosing a design for. */
  const current = designed.some(({ i }) => i === active)
    ? active
    : (designed[0]?.i ?? null)
  const choosePlaybook = (p: Playbook) => {
    setPlaybook(p)
    setPicks({})
    setActive(null)
    if (p.id === playbook.id) return
    setKept('')
    setRemoved([])
    // Another sequence asks other questions. Only who gets it stays answered;
    // the products stay ticked on the card.
    const fresh = newTalk(p)
    setTalk((t) => ({
      ...fresh,
      chat: t.chat,
      answers: {
        ...fresh.answers,
        audience: t.answers.audience,
        audienceProposal: t.answers.audienceProposal,
        productIds: t.answers.productIds,
        time: t.answers.time
      },
      log: [
        ...t.log.filter((l) => 'answer' in l && l.answer === 'audience'),
        ...fresh.log.filter((l) => 'answer' in l && l.answer === 'date')
      ]
    }))
  }
  const referenceName = (id?: string) => known.find((d) => d.id === id)?.subject

  /** What a designed email will follow, in a few words. */
  const designLabel = (i: number) => {
    const id = appliedPicks[i]
    if (picks[i]) return referenceName(id)
    if (!found) return 'Finding a design…'
    if (found.pack?.emails.some((email) => email.id === id))
      return 'From your design pack'
    return id ? `GROS pick · ${referenceName(id)}` : 'In your brand style'
  }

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
    if (open) return go('dates')
    const used = new Set(Object.values(appliedPicks))
    onSetup?.(
      {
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
        audienceProposal: answers.audienceProposal,
        playbook: playbook.id,
        intensity,
        references: Object.fromEntries(
          designed.flatMap(({ i }) =>
            appliedPicks[i] ? [[String(i), appliedPicks[i]!]] : []
          )
        ),
        skipped: plan.flatMap((tp, index) =>
          tp.past || tp.needsNonOpeners || tp.removed ? [index] : []
        )
      },
      known.filter(({ id }) => used.has(id))
    )
  }

  /** The finished plan, open again in the chat with GROS. */
  function changeThePlan() {
    setStep(hasDesigns ? 'designs' : 'dates')
    setFixing('ask')
  }
  const askedOf = (question: SendQuestion) =>
    !!answers.sequence?.questions.includes(question)
  const again = (label: string, question: SendQuestion) => ({
    label,
    choose: () =>
      setTalk((t) => ({
        ...t,
        answers: { ...t.answers, date: anchor },
        log: reopened(t.log, question)
      }))
  })
  const changes =
    fixing === 'remove'
      ? [
          ...live.map(({ title }) => ({
            label: `Remove “${title}”`,
            choose: () =>
              press(`Remove “${title}”`, { remove: [title], back: [] })
          })),
          { label: 'Keep them all', choose: () => setFixing('ask') }
        ]
      : [
          ...(live.length > 1
            ? [
                {
                  label: 'Remove a message',
                  choose: () => setFixing('remove')
                }
              ]
            : []),
          ...plan
            .filter((tp) => tp.removed && !tp.past)
            .map(({ title }) => ({
              label: `Put “${title}” back`,
              choose: () =>
                press(`Put “${title}” back`, { remove: [], back: [title] })
            })),
          again('Change the date or time', 'date'),
          ...(askedOf('products')
            ? [again('Change the products', 'products')]
            : []),
          ...(askedOf('offer') ? [again('Change the code', 'offer')] : []),
          again('Change who gets it', 'audience')
        ]

  const chatting = !!onSetup && (step === 'dates' || !!fixing)

  if (step === 'review' && !fixing)
    return (
      <SequenceReview
        counts={counts}
        messages={live}
        onBack={() => go(hasDesigns ? 'designs' : 'dates')}
        onClose={onClose}
        onChange={onSetup ? () => changeThePlan() : undefined}
        onConfirm={onSetup ? saveSequence : reply ? submit : undefined}
      />
    )
  return (
    <div
      className={`sequence-planner sequence-at-${step}`}
      // CHAT-ROOM-001: the launch is big on the left, the chat on the right.
      data-chat={chatting ? '' : undefined}
    >
      <header className="sequence-header">
        <nav className="sequence-steps" aria-label="Sequence steps">
          {order.slice(0, -1).map((s, i) => (
            <button
              type="button"
              key={s}
              aria-current={s === step ? 'step' : undefined}
              disabled={i > at || (!!fixing && open)}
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
        <section
          className="sequence-main"
          aria-label={fixing ? 'Change the plan' : stepNames[step]}
        >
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
                      onClick={() => {
                        if (level.id === intensity) return
                        setIntensity(level.id)
                        // Another number of messages is another plan.
                        setRemoved([])
                        setPicks({})
                        setActive(null)
                      }}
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

          {(step === 'dates' || fixing) && onSetup ? (
            <>
              <h3 className={fixing ? 'sequence-title' : 'sr-only'}>
                {fixing ? 'Change the plan' : 'Tell GROS about it'}
              </h3>
              <SendChat
                talk={talk}
                answers={given}
                today={today}
                asked={audience?.name}
                change={(update) => setTalk((t) => ({ ...t, ...update(t) }))}
                restart={() => {
                  setKept('')
                  setRemoved([])
                  setTalk(newTalk(playbook))
                }}
                onMessages={changePlan}
                choices={fixing ? changes : undefined}
                known={store}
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
                done={
                  fixing === 'remove'
                    ? 'Which message should I remove?'
                    : fixing
                      ? 'What do you want to change? You can also just tell me, like “remove the last chance email”.'
                      : 'I have everything I need. Go on when you’re ready.'
                }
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

          {step === 'designs' && !fixing ? (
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
                          aria-pressed={current === i}
                          onClick={() => setActive(i)}
                        >
                          <span>
                            <strong>{tp.title}</strong>
                            <span>
                              {shortDate(tp.date)} · {relative(tp.day)}
                            </span>
                          </span>
                          <span className="sequence-design-choice">
                            {designLabel(i)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {current !== null ? (
                    <>
                      <div className="sequence-design-actions">
                        <button
                          type="button"
                          className="campaign-text-button"
                          onClick={() =>
                            setPicks((p) => ({ ...p, [current]: undefined }))
                          }
                        >
                          Let GROS pick
                        </button>
                        {picks[current] && designed.length > 1 ? (
                          <button
                            type="button"
                            className="campaign-text-button"
                            onClick={() =>
                              setPicks(
                                Object.fromEntries(
                                  designed.map(({ i }) => [i, picks[current]])
                                )
                              )
                            }
                          >
                            Use for every designed email
                          </button>
                        ) : null}
                      </div>
                      <SequenceDesignGrid
                        label={`Design for ${plan[current]?.title ?? 'email'}`}
                        designs={designs}
                        loading={!found}
                        chosen={picks[current]}
                        choose={(design) => {
                          if (!known.some(({ id }) => id === design.id))
                            setSearched((all) => [
                              ...all,
                              { picture: null, ...design }
                            ])
                          setPicks((p) => ({ ...p, [current]: design.id }))
                        }}
                      />
                    </>
                  ) : null}
                </>
              ) : (
                <div className="sequence-auto-design">
                  <h4>GROS picks a design for each email</h4>
                  <ul>
                    <li>From brands in your niche and brands you follow</li>
                    <li>
                      {found?.pack
                        ? 'Or from your design pack, when none fits'
                        : 'A different look for each email, when there are enough'}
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
          <h3>{step === 'dates' && !fixing ? 'Info needed' : 'Your launch'}</h3>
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
            {removedCount && onSetup ? ` · ${removedCount} removed` : ''}
          </p>
          {step === 'dates' && !fixing ? (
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
          ) : null}
          {chatting || step !== 'dates' ? (
            <ol>
              {plan.map((tp, i) => {
                const Icon = campaignIcon[tp.channel]
                return (
                  <li
                    key={i}
                    className={`${tp.day === 0 ? 'is-anchor' : ''} ${tp.past || tp.removed ? 'is-past' : ''}`}
                  >
                    <span className="sequence-when">
                      <strong>
                        {step === 'sequence' ||
                        step === 'intensity' ||
                        (step === 'dates' && !dated)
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
                        {tp.removed
                          ? 'Removed'
                          : tp.past
                            ? 'Skipped · date has passed'
                            : formatLabel[tp.channel]}
                      </span>
                    </span>
                  </li>
                )
              })}
            </ol>
          ) : null}
          {step === 'designs' && !fixing && onSetup ? (
            <button
              type="button"
              className="sequence-change"
              onClick={changeThePlan}
            >
              Change the plan
            </button>
          ) : null}
        </aside>
      </div>
      <footer className="sequence-footer campaign-modal-footer">
        <button
          type="button"
          className="campaign-button"
          disabled={
            step === 'dates' || fixing
              ? !live.length || open
              : // He sees what GROS picks before he goes on.
                step === 'designs' && !found
          }
          onClick={() =>
            go(fixing ? (hasDesigns ? 'designs' : 'review') : order[at + 1]!)
          }
        >
          {fixing ? 'Done' : 'Next'}
        </button>
      </footer>
    </div>
  )
}

function SequenceReview({
  counts,
  messages,
  onBack,
  onChange,
  onClose,
  onConfirm
}: {
  counts: ReturnType<typeof mix>
  messages: DatedTouchpoint[]
  onBack: () => void
  onChange?: () => void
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
        {onChange ? (
          <button
            type="button"
            className="campaign-text-button"
            onClick={onChange}
          >
            Change the plan
          </button>
        ) : null}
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
