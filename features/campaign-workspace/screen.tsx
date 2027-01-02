'use client'
import { CampaignModeControl, BuildDeliveryControl } from './delivery-controls'
import { NextIdeasPanel } from './next-ideas-panel'
import { MoveButton, useCampaignMover } from './campaign-mover'
import type { NextIdea } from './next-ideas'
import { CampaignSetupPanel } from './setup-panel'
import { audienceContext } from '@/features/audiences/campaign-intent'
import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { CampaignReplyContext } from './reply-context'
import type { Route } from 'next'
import { useRouter } from 'next/navigation'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import {
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Mail,
  Plus,
  Sparkles,
  Users,
  X
} from 'lucide-react'
import { AppPage } from '@/components/gros/nav'
import { setupEditContext } from './setup-defaults'
import { Conversation } from '@/features/gros/conversation'
import { ProposalsCard } from '@/features/gros/screen'
import type { AskView } from '@/features/gros/read-model'
import { CampaignPreview } from './preview'
import { ReuseDialog } from './reuse-dialog'
import { CampaignWindow } from './campaign-window'
import { LoadingSignal } from '@/components/gros/loading-signal'
import { MonthPlanIntro, MonthPlanSteps } from './month-plan-intro'
import { MonthBoard } from './month-board-panel'
import { movedPlan, planContext } from './month-board'
import { readAnswer } from '@/features/gros/answer'
import { cardIcon, CampaignPlanReviewContext, PlanBesideChat } from './chat-ui'
import { openDay } from '@/features/holidays/closed-days'
import { addDays } from './playbooks'
import {
  adjacentMonth,
  cardKind,
  compareCampaigns,
  monthDays,
  type CampaignCard
} from './contracts'
import type { CampaignPageData } from './data'
import { useMadeSegments } from '@/features/segments/segment-maker'
import { ReferenceCampaignModal } from '@/features/email-replica/campaign-modal'
import type { SequenceDesign } from './sequence-design-grid'
import { DesignFinder } from './design-finder'
import { topicTerms } from './holiday-match'
import { HolidayOffer, holidaySeed, type OfferChoice } from './holiday-offer'
import { StealHandoff, StealSteps } from './steal-flow'
import { KlaviyoAutoSync } from '@/features/klaviyo-mirror/auto-sync'
import { CampaignRemovalDialog } from './removal-dialog'
import { DeletedInKlaviyoNotes } from './deleted-notes'
import { planMonth } from './plan-approval'
import { KeepNewestPlan, OlderIdeasContext } from './plan-approve'
import type { CampaignDesign } from './design-model'
import { findPlaybook } from './playbooks'
import { SequenceCardFace } from './sequence-card'
import {
  sampleBrand,
  searchCards,
  sequenceShelf,
  type CardBrand,
  type SequenceShelf
} from './sequence-cards'
import { SequencePlanner } from './sequence-planner'
import type { SetupInput, SetupRow } from './setup-contract'
import {
  answersFrom,
  keepIdea,
  asText,
  noAnswers,
  sendSeed,
  sendTitle,
  type SendAnswers
} from './send-brief'
import { SendChat, type SendTalk } from './send-chat'
import {
  emptySend as newSend,
  restoreSession,
  sessionInput,
  type SendSession as Send
} from './send-session'
import { useSendSession } from './use-send-session'
import { setupCall } from './setup-client'
import type { SetupProduct } from './setup-defaults'
import {
  CampaignList,
  campaignStage,
  SentCampaignActions
} from './campaign-list'
import {
  openingContext,
  openingQuery,
  type CampaignOpening as Opening
} from './creation'

type Mode = Opening['mode']

/** A chat with nothing in it yet, shown while the page reads the chats. */
const newChat: Extract<AskView, { kind: 'ready' }> = {
  kind: 'ready',
  owner: true,
  chats: [],
  open: null,
  missing: false,
  campaigns: [],
  references: []
}
const sendDialog = 'campaign-single-dialog campaign-send-dialog'
/** Closing hides the planner; Start over is the only way to discard its session. */
const freshSend = (s: Send): Send => s
const titles: Record<Mode, string> = {
  sequence: 'Launch a campaign sequence',
  single: 'Send an email',
  month: 'Plan my month'
}
const monthPlanTitle = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC'
})
const newOptions = [
  {
    kind: 'month',
    label: 'Plan my month',
    description: 'GROS drafts your campaign calendar for the month.',
    Icon: CalendarDays
  },
  {
    kind: 'single',
    label: 'Send an email',
    description: 'One email. Takes about a minute to set up.',
    Icon: Mail
  },
  {
    kind: 'sequence',
    label: 'Plan a sequence',
    description: 'Dated emails around a launch or a sale.',
    Icon: SequenceIcon
  },
  {
    kind: 'follow',
    label: 'Follow a brand',
    description: 'Find their latest emails and make them yours.',
    Icon: Users
  }
] as const

function SequenceIcon({ size }: { size: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <circle cx="5" cy="12" r="2" />
      <circle cx="12" cy="12" r="2" />
      <circle cx="19" cy="12" r="2" />
      <path d="M7 12h3M14 12h3" />
    </svg>
  )
}

const labelDate = (
  day: string,
  options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }
) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', {
    ...options,
    timeZone: 'UTC'
  })

function clickedBackdrop(event: React.MouseEvent<HTMLDialogElement>) {
  if (event.target !== event.currentTarget) return false
  const box = event.currentTarget.getBoundingClientRect()
  return (
    event.clientX < box.left ||
    event.clientX > box.right ||
    event.clientY < box.top ||
    event.clientY > box.bottom
  )
}

export function CampaignScreen({
  data,
  chat: readChat,
  initial,
  audienceProblem,
  initialReference,
  initialView = 'calendar',
  initialDay = null,
  approveAngles = false,
  sequences = sequenceShelf(),
  cardBrand = sampleBrand
}: {
  /** The sequence cards, as the admin set them, and the store's look. */
  sequences?: SequenceShelf
  cardBrand?: CardBrand
  audienceProblem?: string
  /** ANGLE-002: the owner approved no angle yet. It never holds a campaign. */
  approveAngles?: boolean
  data: CampaignPageData
  initialReference?: CampaignPageData['references'][number] | null
  initialView?: 'calendar' | 'list'
  initialDay?: string | null
  chat: AskView | null
  initial: Opening | null
}) {
  const router = useRouter()
  const [opening, setOpening] = useState<Opening | null>(initial)
  // Set up needs nothing from the chats: a new month never waits for them, and
  // chats that could not be read never take away what he filled in.
  const chat =
    data.owner &&
    opening?.mode === 'month' &&
    !opening.chat &&
    readChat?.kind !== 'ready'
      ? newChat
      : readChat
  const initiallyDirect = Boolean(
    data.owner &&
    (initial?.setup ||
      (initial?.reference && !initial.chat && !initial.gallery))
  )
  const [direct, setDirect] = useState(initiallyDirect)
  const holidayOn = (date: string) =>
    (data.holidays?.dates ?? [])
      .filter((d) => d.date === date)
      .map((d) => d.name)
      .join(', ')
  /** A reload on Check keeps the holiday's brief and "no offer". */
  const openingSeed = (): Partial<SetupInput> | undefined => {
    const name =
      initiallyDirect && initial?.holiday && initial.reference
        ? holidayOn(initial.date)
        : ''
    return name && initial?.reference
      ? {
          ...holidaySeed(name, initial.date, data.today),
          mode: 'steal',
          reference: initial.reference,
          channel: 'email_design'
        }
      : undefined
  }
  const [seed, setSeed] = useState(openingSeed)
  const [send, setSend] = useState(newSend)
  const session = useSendSession({
    send,
    setSend,
    scope: data.sessionScope,
    date: opening?.date ?? data.today,
    seed,
    resume: initial?.setup
  })
  const [newChoices, setNewChoices] = useState(false)
  /** "GROS suggests": opens above the calendar and pushes it down. */
  const [suggesting, setSuggesting] = useState(false)
  const [sequenceQuery, setSequenceQuery] = useState('')
  const [allSequences, setAllSequences] = useState(false)
  const sequenceTiles = sequenceQuery.trim()
    ? searchCards(sequences.cards, sequenceQuery)
    : sequences.first
  const [list, setList] = useState(initialView === 'list')
  const [listDay, setListDay] = useState(initialDay)
  const [picked, setSelected] = useState<CampaignCard | null>(null)
  // An open preview follows the refreshed calendar (a scheduled email that
  // went out gets a new card id, but keeps its Klaviyo campaign).
  const selected =
    picked &&
    (data.cards.find((c) => c.id === picked.id) ??
      data.cards.find(
        (c) =>
          picked.klaviyoCampaignId &&
          c.klaviyoCampaignId === picked.klaviyoCampaignId
      ) ??
      picked)
  const { segments, add: addSegment } = useMadeSegments(data.audiences)
  const [deleting, setDeleting] = useState<CampaignCard | null>(null)
  const [reusing, setReusing] = useState<CampaignCard | null>(null)
  const [removedCards, setRemovedCards] = useState<string[]>([])
  const refreshCampaigns = useCallback(() => router.refresh(), [router])
  const campaignRemoved = useCallback(
    (id: string) => {
      setRemovedCards((current) => [...current, id])
      setDeleting(null)
      router.refresh()
    },
    [router, setDeleting, setRemovedCards]
  )
  const [referenceCampaign, setReferenceCampaign] = useState<string | null>(
    null
  )
  const [openingClaude, setOpeningClaude] = useState<string | null>(null)
  function resumeCampaign(id: string, date?: string) {
    setDirect(true)
    setSeed(undefined)
    open('single', date ?? data.today, undefined, { setup: id })
  }
  function selectCampaign(c: CampaignCard) {
    if (c.setupId && data.owner) resumeCampaign(c.setupId, c.date ?? undefined)
    else if (c.referenceCampaign) setReferenceCampaign(c.referenceCampaign)
    else setSelected(c)
  }
  const [chosenDesign, setChosenDesign] = useState<CampaignDesign | null>(null)
  const [sequenceDesigns, setSequenceDesigns] = useState<SequenceDesign[]>([])
  /** Plan my month: the designs are open, not the list. */
  const [holding, setHolding] = useState(false)
  const [designing, setDesigning] = useState(false)
  const [galleryQuery, setGalleryQuery] = useState('')
  const pickReference = Boolean(opening?.gallery)
  const [holidayOffer, setHolidayOffer] = useState<OfferChoice | null>(null)
  const holiday = opening?.holiday ? holidayOn(opening.date) : ''
  const resumeSetup = opening?.setup
  const [resumeError, setResumeError] = useState('')
  const [readSession, setReadSession] = useState<string | null>(null)
  const readingSession = !!resumeSetup && readSession !== resumeSetup
  useEffect(() => {
    if (!resumeSetup) return
    let live = true
    void setupCall<{
      setup: SetupRow
      reference?: { id: string; subject: string | null; html?: string } | null
    }>({ op: 'read', id: resumeSetup })
      .then(({ setup, reference }) => {
        if (!live) return
        const restored = restoreSession(setup)
        if (!restored) return
        setSend(restored)
        setSeed(setup.input)
        setDirect(false)
        if (reference)
          setChosenDesign({
            ...reference,
            subject: reference.subject ?? 'Saved design',
            source: 'Saved design',
            channel: 'email_design',
            html: reference.html ?? '',
            text: ''
          })
      })
      .catch(() => {
        if (live)
          setResumeError(
            'Your saved email could not be opened. Close and resume it to try again.'
          )
      })
      .finally(() => {
        if (live) setReadSession(resumeSetup)
      })
    return () => {
      live = false
    }
  }, [resumeSetup])
  const incoming = initial ? openingQuery(initial) : ''
  const [route, setRoute] = useState({
    month: data.month,
    incoming,
    chat: initial?.chat,
    view: initialView,
    day: initialDay
  })
  if (
    route.month !== data.month ||
    route.incoming !== incoming ||
    route.chat !== initial?.chat ||
    route.view !== initialView ||
    route.day !== initialDay
  ) {
    setRoute({
      month: data.month,
      incoming,
      chat: initial?.chat,
      view: initialView,
      day: initialDay
    })
    setList(initialView === 'list')
    setListDay(initialDay)
    const current = opening ? openingQuery(opening) : ''
    if (current !== incoming || route.month !== data.month) {
      setOpening(initial)
      setDirect(initiallyDirect)
      setChosenDesign(null)
      setSeed(openingSeed())
      setSend(newSend)
      setSelected(null)
      setReferenceCampaign(null)
      setOpeningClaude(null)
      setNewChoices(false)
      setGalleryQuery('')
    } else if (initial?.chat !== opening?.chat) {
      setOpening(initial)
    }
  }
  const referenceInSetup = [chosenDesign, initialReference].find(
    (reference) =>
      reference && reference.id === (opening?.reference ?? seed?.reference)
  )
  const mainReferences =
    referenceInSetup &&
    !data.references.some(({ id }) => id === referenceInSetup.id)
      ? [
          {
            id: referenceInSetup.id,
            subject: referenceInSetup.subject,
            html: referenceInSetup.html ?? ''
          },
          ...data.references
        ]
      : data.references
  // Designs from his niche or design pack keep their names in the setup.
  const setupReferences = [
    ...mainReferences,
    ...sequenceDesigns
      .filter(({ id }) => !mainReferences.some((r) => r.id === id))
      .map(({ id, subject, html }) => ({ id, subject, html: html ?? '' }))
  ]
  const isSteal = Boolean(
    opening?.reference && (!seed || seed.mode === 'steal')
  )
  /** The owner's guided "Send an email", not a chat or a chosen design. */
  const sending = Boolean(
    data.owner &&
    opening?.mode === 'single' &&
    !opening.chat &&
    !opening.reference &&
    (!opening.setup || !!send.row?.input.conversation) &&
    !opening.gallery &&
    // An audience idea is no Klaviyo segment yet: the chat finds one.
    !(opening.audience && !opening.audience.segmentId) &&
    !direct
  )
  const sendAnswers: SendAnswers = {
    ...send.answers,
    audience: send.answers.audience || opening?.audience?.segmentId || '',
    date:
      send.answers.date ??
      (opening
        ? opening.date <= data.today
          ? openDay(addDays(data.today, 1), data.closed)
          : opening.date
        : null)
  }
  /** Opens Pick a design on emails like this one. */
  const designsLike = (
    sendAnswers.topic ? topicTerms[sendAnswers.topic] : sendAnswers.designWords
  ).join(', ')
  /** Check can still answer after he closed it: never into another email. */
  const changeThis = (update: (s: Send) => Send) =>
    setSend((s) => (s.request === send.request ? update(s) : s))
  const changeSend = (update: (talk: SendTalk) => Partial<SendTalk>) => {
    setSend((s) => {
      const patch = update(s)
      return {
        ...s,
        ...patch,
        request: s.request ?? crypto.randomUUID(),
        ...(patch.answers
          ? { answers: keepIdea(s.answers, patch.answers) }
          : {})
      }
    })
  }
  function toDesigns() {
    setSend((s) => ({
      ...s,
      step: 2,
      beside: 2,
      design: null,
      autoBuild: false,
      answers: { ...s.answers, channel: 'email_design' }
    }))
  }
  function checkSend(
    answers: SendAnswers,
    products: SetupProduct[],
    reference: string | null
  ) {
    setSend((s) => ({
      ...s,
      step: 3,
      beside: 3,
      check: s.check + 1,
      answers,
      products,
      design: reference,
      autoBuild: !!reference,
      request: s.request ?? crypto.randomUUID()
    }))
    setSeed(sendSeed(answers, products, reference))
  }
  const dialog = useRef<HTMLDialogElement>(null)
  const previewDialog = useRef<HTMLDialogElement>(null)
  const newDialog = useRef<HTMLDialogElement>(null)
  const origin = useRef<HTMLElement | null>(null)
  const newCampaignButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const el = newDialog.current
    if (!el) return
    if (newChoices && !el.open) el.showModal()
    if (!newChoices && el.open) el.close()
  }, [newChoices])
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
  const day = listDay?.startsWith(data.month + '-') ? listDay : null
  const monthHref = (
    month: string,
    listView = list,
    date: string | null = null
  ) => {
    const params = new URLSearchParams({ month })
    if (listView) params.set('view', 'list')
    if (listView && date) params.set('day', date)
    return `/plan?${params}` as Route
  }
  const base = monthHref(data.month, list, day)
  function open(
    mode: Mode,
    date = data.today,
    chatId?: string,
    intent: Pick<
      Opening,
      'purpose' | 'reference' | 'audience' | 'setup' | 'gallery' | 'holiday'
    > = {}
  ) {
    if (!opening && !selected)
      origin.current = document.activeElement as HTMLElement | null
    if (!opening) setSend((s) => (s.failed ? s : freshSend(s)))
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
  /** Describe is already answered by the idea: straight to its designs. */
  function createIdea(idea: NextIdea) {
    setDirect(false)
    setChosenDesign(null)
    open('single', idea.date)
    setSend({
      ...newSend,
      step: 2,
      beside: 2,
      // A saved idea can be older than a new part of the answers.
      answers: { ...noAnswers, ...idea.answers },
      products: idea.products
    })
  }
  function close() {
    setDesigning(false)
    setOpeningClaude(null)
    setDirect(false)
    if (!sending) {
      setSeed(undefined)
      setChosenDesign(null)
    }
    setSequenceDesigns([])
    setSend(freshSend)
    setGalleryQuery('')
    setOpening(null)
    const destination =
      opening?.mode === 'month' && opening.chat
        ? monthHref(opening.date.slice(0, 7))
        : base
    router.replace(destination, { scroll: false })
  }
  function trackClaude(id: string) {
    close()
    setReferenceCampaign(id)
  }
  function dismissPlanner() {
    if (openingClaude) trackClaude(openingClaude)
    else close()
  }
  const mover = useCampaignMover({
    cards: data.cards,
    today: data.today,
    refresh: refreshCampaigns
  })
  const cards = mover.cards.filter(
    (card) => card.state === 'sent' || !removedCards.includes(card.id)
  )
  function startMove(card: CampaignCard) {
    setSelected(null)
    if (list) showView(false)
    mover.choose(card)
  }
  const monthCards = cards.filter(
    (card) => !card.date || card.date.startsWith(data.month)
  )
  const calendar = monthDays(data.month)
  const holidays =
    data.holidays?.dates.filter((d) => d.date.startsWith(data.month)) ?? []
  const modalBase = opening ? `${base}&${openingQuery(opening)}` : base
  const nextMonth = adjacentMonth(
    data.month < data.today.slice(0, 7) ? data.today.slice(0, 7) : data.month,
    1
  )
  function startMonth() {
    setNewChoices(false)
    setDirect(false)
    open('month', `${nextMonth}-01`)
    if (newChoices) origin.current = newCampaignButton.current
  }
  function startHoliday(date: string) {
    setSeed(undefined)
    setDirect(false)
    setGalleryQuery('')
    setChosenDesign(null)
    setHolidayOffer(null)
    open('single', date, undefined, { gallery: true, holiday: true })
  }
  function startNew(
    kind: 'single' | 'sequence' | 'steal',
    query = '',
    all = false
  ) {
    session.clear()
    setSend(newSend)
    setNewChoices(false)
    setSeed(undefined)
    setDirect(false)
    setGalleryQuery(query)
    setAllSequences(kind === 'sequence' && all)
    open(kind === 'sequence' ? 'sequence' : 'single', data.today, undefined, {
      gallery: kind === 'steal' ? true : undefined
    })
    if (newChoices) origin.current = newCampaignButton.current
  }
  function showView(nextList: boolean, date: string | null = null) {
    setListDay(date)
    setList(nextList)
    // This display change already has the month's data. An older server
    // navigation can otherwise restore List after the owner chose Calendar.
    window.history.replaceState(null, '', monthHref(data.month, nextList, date))
  }
  const waitingPlan = data.owner
    ? data.waitingPlans.find((p) => p.month === data.month)
    : undefined
  // Approving a plan that waits already replaces them all.
  const stackedPlan =
    data.owner && !waitingPlan
      ? data.stackedPlans.find((p) => p.month === data.month)
      : undefined
  const stackedIdeas = data.cards.filter(
    (c) =>
      c.move?.kind === 'plan' &&
      c.chat !== stackedPlan?.chat &&
      c.date?.startsWith(data.month)
  ).length
  const upcomingHolidays = holidays
    .filter((h) => h.date >= data.today)
    .map((h) => `${h.date}: ${h.name}`)
  const monthChat =
    opening?.mode === 'month' && chat?.kind === 'ready' ? chat.open : null
  const monthPlan = monthChat?.messages
    .map((message) => {
      const answer = message.fromGros ? readAnswer(message.body) : null
      const ui = answer?.campaignUi
      return ui?.type === 'plan'
        ? {
            version: message.id,
            // A plan from before there was an approval is on the calendar.
            approval:
              answer?.approved ?? (answer?.proposed ? null : { month: null }),
            plan: {
              title: ui.title,
              campaigns: movedPlan(ui.campaigns, data.cards, monthChat.id)
            }
          }
        : null
    })
    .findLast((found) => found !== null)
  /** Months with ideas of other plans, which approving this one replaces. */
  const olderIdeas =
    opening?.mode === 'month'
      ? new Set(
          data.cards.flatMap((c) =>
            c.move?.kind === 'plan' && c.chat !== monthChat?.id && c.date
              ? [c.date.slice(0, 7)]
              : []
          )
        )
      : null
  const sequence =
    opening?.mode === 'sequence' ? (
      <SequencePlanner
        cards={sequences}
        brand={cardBrand}
        showAll={allSequences}
        onClose={close}
        purpose={opening.purpose}
        date={opening.date}
        today={data.today}
        closed={data.closed}
        references={data.references}
        audience={opening.audience}
        holidays={upcomingHolidays}
        country={data.holidays?.country}
        onSetup={
          data.owner
            ? (choices, designs) => {
                setSequenceDesigns(designs)
                setSeed({ ...choices, mode: 'sequence' })
                setDirect(true)
              }
            : undefined
        }
      />
    ) : null
  const setupPanel = opening ? (
    <CampaignSetupPanel
      key={
        resumeSetup ??
        `${openingQuery(opening)}${sending ? `:${send.check}` : ''}`
      }
      opening={opening}
      today={data.today}
      closed={data.closed}
      references={setupReferences}
      editChat={(choices) =>
        chat?.kind === 'ready' ? (
          <Conversation
            view={chat}
            assistant="GROS"
            proposals={null}
            embedded={{
              base: modalBase,
              context: setupEditContext(choices),
              compact: true,
              revision: true,
              title: 'What would you like to change?'
            }}
          />
        ) : chat?.kind === 'unread' ? (
          <p role="alert">{chat.reason}</p>
        ) : (
          <LoadingSignal words="Opening GROS" compact />
        )
      }
      resume={resumeSetup}
      seed={
        sending && send.request && data.sessionScope
          ? sessionInput({ ...send, answers: sendAnswers }, opening.date, seed)
          : seed
      }
      guided={
        sending && send.request
          ? {
              request: send.request,
              row: send.row,
              who: sendAnswers.who,
              title: (input, products) =>
                sendAnswers.title ??
                sendTitle(sendAnswers.topic, input.productIds, products),
              toDesigns,
              onInput: (input) => {
                changeThis((s) =>
                  // It waits beside the chat: his answer there comes first.
                  s.step === 1
                    ? s
                    : { ...s, input, answers: answersFrom(s.answers, input) }
                )
              },
              persist: data.sessionScope
                ? (input) => session.persist(input, send.request!)
                : undefined,
              autoBuild: !!send.autoBuild,
              onSaved: (row) => changeThis((s) => ({ ...s, row })),
              onBuilding: (building) => {
                changeThis((s) => ({ ...s, building }))
              },
              wait: !!send.ask,
              rewrite: send.rewrite,
              onRewrite: (id) =>
                setSend((s) =>
                  s.rewrite?.id === id ? { ...s, rewrite: null } : s
                ),
              onBuilt: () => changeThis((s) => ({ ...s, built: true })),
              onReady: () =>
                changeThis((s) => (s.finished ? s : { ...s, finished: true }))
            }
          : undefined
      }
      onBack={
        resumeSetup || !(isSteal || opening.chat || sequence)
          ? undefined
          : () => {
              setDirect(false)
              if (isSteal)
                open('single', opening.date, opening.chat, {
                  audience: opening.audience,
                  gallery: true,
                  holiday: opening.holiday
                })
            }
      }
      onDone={close}
      // In the chat the handoff is the next card, not another window.
      onClaudeOpening={sending ? undefined : setOpeningClaude}
      onStealQueued={sending ? undefined : trackClaude}
    />
  ) : null
  const reviewable = monthCards.some(
    (card) =>
      card.state === 'scheduled' && !!card.date && card.date >= data.today
  )
  return (
    <div className="campaign-page">
      <AppPage current="plan" title="Campaigns" hideHeading>
        <div className="campaign-workspace">
          {send.request && (send.log.length > 0 || send.row) && !opening ? (
            <button
              className="campaign-text-button"
              type="button"
              onClick={() => {
                setDirect(false)
                open('single', send.answers.date ?? data.today)
              }}
            >
              Resume email{send.answers.title ? `: ${send.answers.title}` : ''}
            </button>
          ) : null}
          {approveAngles || reviewable ? (
            <div className="campaign-review-entry">
              {approveAngles ? (
                <Link href="/brand/angles" className="campaign-text-button">
                  Approve your angles <ArrowRight size={16} />
                </Link>
              ) : null}
              {reviewable ? (
                <Link href="/plan/review" className="campaign-text-button">
                  Review scheduled campaigns <ArrowRight size={16} />
                </Link>
              ) : null}
            </div>
          ) : null}
          <section className="campaign-dates" aria-label="Campaign dates">
            <div className="campaign-toolbar">
              <div className="campaign-month-control">
                <h2 className="campaign-month-name">
                  {labelDate(`${data.month}-01`, { month: 'long' })}
                </h2>
                <div className="campaign-month-arrows">
                  <Link
                    className="campaign-icon-button"
                    aria-label="Previous month"
                    href={monthHref(adjacentMonth(data.month, -1))}
                  >
                    <ChevronLeft size={20} />
                  </Link>
                  <Link
                    className="campaign-icon-button"
                    aria-label="Next month"
                    href={monthHref(adjacentMonth(data.month, 1))}
                  >
                    <ChevronRight size={20} />
                  </Link>
                </div>
                <div
                  className="campaign-view-toggle"
                  role="group"
                  aria-label="Campaign view"
                >
                  <button
                    type="button"
                    aria-pressed={!list}
                    onClick={() => showView(false)}
                  >
                    Calendar
                  </button>
                  <button
                    type="button"
                    aria-pressed={list}
                    onClick={() => showView(true)}
                  >
                    List
                  </button>
                </div>
              </div>
              <div className="campaign-toolbar-actions">
                {data.klaviyoSync ? (
                  <KlaviyoAutoSync pulledAt={data.klaviyoSync.pulledAt} />
                ) : null}
                <button
                  type="button"
                  className="campaign-plan-link campaign-suggest-pill"
                  aria-expanded={suggesting}
                  aria-controls="campaign-suggestions"
                  onClick={() => setSuggesting((open) => !open)}
                >
                  <Sparkles size={18} aria-hidden="true" />
                  GROS suggests
                </button>
                {data.owner ? (
                  <>
                    <button
                      type="button"
                      onClick={startMonth}
                      className="campaign-plan-link"
                    >
                      <CalendarDays size={20} aria-hidden="true" />
                      Plan {labelDate(`${nextMonth}-01`, { month: 'long' })}
                    </button>
                    <CampaignModeControl />
                  </>
                ) : null}
                <button
                  ref={newCampaignButton}
                  type="button"
                  className="campaign-button"
                  aria-haspopup="dialog"
                  aria-expanded={newChoices}
                  aria-controls="campaign-new-choices"
                  onClick={() => setNewChoices(true)}
                >
                  <Plus size={18} /> New
                </button>
              </div>
            </div>
            {/* Read while closed, so the ideas are there at the click. */}
            <div id="campaign-suggestions" hidden={!suggesting}>
              <NextIdeasPanel
                owner={data.owner}
                create={createIdea}
                close={() => setSuggesting(false)}
              />
            </div>
            <DeletedInKlaviyoNotes
              notes={data.deletedInKlaviyo}
              owner={data.owner}
            />
            {stackedPlan && stackedIdeas ? (
              <KeepNewestPlan
                key={stackedPlan.month}
                stacked={stackedPlan}
                older={stackedIdeas}
              />
            ) : null}
            {waitingPlan ? (
              <div className="campaign-deleted-notes campaign-waiting-plan">
                <p>
                  Your plan of {waitingPlan.count}{' '}
                  {waitingPlan.count === 1 ? 'campaign' : 'campaigns'} for{' '}
                  {labelDate(`${data.month}-01`, { month: 'long' })} waits for
                  your approval.
                </p>
                {waitingPlan.wholeMonth ? (
                  <button
                    type="button"
                    className="campaign-text-button"
                    onClick={() =>
                      open('month', `${data.month}-01`, waitingPlan.chat)
                    }
                  >
                    Open plan
                  </button>
                ) : (
                  <a
                    className="campaign-text-button"
                    href={`/gros?chat=${waitingPlan.chat}`}
                  >
                    Open plan
                  </a>
                )}
              </div>
            ) : null}
            {list ? (
              <CampaignList
                cards={day ? cards : monthCards}
                holidays={holidays}
                day={day}
                clearDay={() => showView(true)}
                onDelete={data.owner ? setDeleting : undefined}
                onMove={data.owner ? startMove : undefined}
                canMove={mover.canMove}
                onSelect={(c) => {
                  origin.current = document.activeElement as HTMLElement
                  selectCampaign(c)
                }}
              />
            ) : (
              <div
                className="campaign-calendar campaign-calendar-scroll"
                role="region"
                aria-label="Month calendar"
                tabIndex={0}
              >
                <div className="campaign-calendar-grid">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(
                    (name) => (
                      <span className="campaign-weekday" key={name}>
                        {name}
                      </span>
                    )
                  )}
                  {calendar.map((day) => {
                    const daily = cards
                      .filter((c) => c.date === day.date)
                      .sort(compareCampaigns)
                    const dates = holidays.filter((d) => d.date === day.date)
                    return (
                      <div
                        key={day.date}
                        className={`campaign-day ${!day.current ? 'other-month' : ''} ${day.date === data.today ? 'is-today' : day.date < data.today ? 'is-past' : ''} ${mover.over === day.date ? 'is-drop' : ''}`}
                        {...(data.owner ? mover.target(day.date) : {})}
                      >
                        {mover.choosing && mover.canDrop(day.date) ? (
                          <button
                            type="button"
                            className="campaign-day-target"
                            aria-label={`Move to ${labelDate(day.date, { month: 'long', day: 'numeric', year: 'numeric' })}`}
                            onClick={() => mover.drop(day.date)}
                          />
                        ) : null}
                        <div className="campaign-day-top">
                          <button
                            type="button"
                            className="campaign-day-heading"
                            aria-label={`Plan a campaign for ${labelDate(day.date, { month: 'long', day: 'numeric', year: 'numeric' })}`}
                            onClick={() => open('single', day.date)}
                            disabled={day.date < data.today}
                            aria-current={
                              day.date === data.today ? 'date' : undefined
                            }
                          >
                            <span>{Number(day.date.slice(-2))}</span>
                          </button>
                          {dates.length ? (
                            <button
                              className="campaign-holiday"
                              type="button"
                              onClick={() => startHoliday(day.date)}
                              disabled={day.date < data.today}
                            >
                              {dates.map((d) => d.name).join(', ')}
                            </button>
                          ) : null}
                        </div>
                        {daily.slice(0, 2).map((card) => {
                          const Icon = cardIcon(card)
                          const { label, detail } = campaignStage(card)
                          const movable = data.owner && mover.canMove(card)
                          const event = (
                            <button
                              key={card.id}
                              type="button"
                              className={`campaign-calendar-event state-${card.state}`}
                              onClick={() => {
                                origin.current =
                                  document.activeElement as HTMLElement
                                selectCampaign(card)
                              }}
                            >
                              <Icon size={15} aria-hidden="true" />
                              <span>
                                <span
                                  className="campaign-event-name"
                                  title={card.title}
                                >
                                  {card.title}
                                </span>
                                <small>
                                  {cardKind(card)} · {label}
                                  {detail ? ` · ${detail}` : ''}
                                </small>
                              </span>
                            </button>
                          )
                          return movable ? (
                            <div
                              key={card.id}
                              className={`campaign-calendar-item state-${card.state}`}
                              {...mover.drag(card)}
                            >
                              {event}
                              <MoveButton card={card} onMove={startMove} />
                            </div>
                          ) : (
                            event
                          )
                        })}
                        {daily.length > 2 ? (
                          <button
                            type="button"
                            className="campaign-more"
                            onClick={() => showView(true, day.date)}
                          >
                            +{daily.length - 2} campaigns
                          </button>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
            {mover.bar}
          </section>
          <section className="campaign-shelf" aria-label="Launch a sequence">
            <header>
              <h2>Launch a sequence</h2>
              <div className="campaign-shelf-controls">
                <input
                  type="search"
                  aria-label="Search sequences"
                  placeholder="Search sequences"
                  maxLength={120}
                  value={sequenceQuery}
                  onChange={(event) => setSequenceQuery(event.target.value)}
                />
                <button
                  className="campaign-shelf-link"
                  type="button"
                  onClick={() => startNew('sequence', '', true)}
                >
                  See all {sequences.cards.length}
                </button>
              </div>
            </header>
            {sequenceTiles.length === 0 ? (
              <p className="campaign-design-notice">No matching sequences.</p>
            ) : null}
            <div className="sequence-cards">
              {sequenceTiles.map((card, index) => (
                <button
                  key={card.id}
                  type="button"
                  className="sequence-card"
                  data-theme={card.theme}
                  aria-label={card.name}
                  aria-describedby={`campaign-sequence-size-${card.id}`}
                  onClick={() => {
                    setAllSequences(false)
                    open('sequence', data.today, undefined, {
                      purpose: card.id
                    })
                  }}
                >
                  <SequenceCardFace
                    card={card}
                    brand={cardBrand}
                    start={index}
                    metaId={`campaign-sequence-size-${card.id}`}
                  />
                </button>
              ))}
            </div>
          </section>
          <DesignFinder
            shelf
            autoBrowse
            onBrowse={(query) => startNew('steal', query)}
            choose={(design) => {
              setChosenDesign(design)
              setSeed({
                mode: 'steal',
                reference: design.id,
                channel: 'email_design'
              })
              setDirect(data.owner)
              open('single', data.today, undefined, { reference: design.id })
            }}
          />
          {data.error ? (
            <p role="alert" className="campaign-error">
              {data.error}
            </p>
          ) : null}
          <div>
            <Link href="/plan/strategy" className="campaign-text-button">
              Existing strategy <ArrowRight size={16} />
            </Link>
          </div>
        </div>
        <dialog
          ref={newDialog}
          id="campaign-new-choices"
          aria-labelledby="campaign-new-title"
          className="campaign-dialog campaign-new-dialog"
          onCancel={(event) => {
            event.preventDefault()
            setNewChoices(false)
          }}
          onClick={(event) => {
            if (clickedBackdrop(event)) setNewChoices(false)
          }}
        >
          {newChoices ? (
            <>
              <header className="campaign-dialog-header">
                <h2 id="campaign-new-title">New</h2>
                <button
                  type="button"
                  className="campaign-icon-button"
                  aria-label="Close"
                  onClick={() => setNewChoices(false)}
                >
                  <X size={22} />
                </button>
              </header>
              <div
                className="campaign-new-grid"
                role="group"
                aria-label="New campaign options"
              >
                {newOptions.map(({ kind, label, description, Icon }) => {
                  if (!data.owner && (kind === 'month' || kind === 'follow'))
                    return null
                  const tile = (
                    <>
                      <span className="campaign-new-icon" aria-hidden="true">
                        <Icon size={24} />
                      </span>
                      <span className="campaign-new-copy">
                        <strong>{label}</strong>
                        <span>{description}</span>
                      </span>
                    </>
                  )
                  if (kind === 'follow')
                    return (
                      <Link
                        key={kind}
                        href={
                          `/plan/follow?month=${data.month}${list ? '&view=list' : ''}` as Route
                        }
                        aria-label={label}
                        onClick={() => setNewChoices(false)}
                      >
                        {tile}
                      </Link>
                    )
                  return (
                    <button
                      key={kind}
                      type="button"
                      aria-label={label}
                      onClick={
                        kind === 'month' ? startMonth : () => startNew(kind)
                      }
                    >
                      {tile}
                    </button>
                  )
                })}
              </div>
            </>
          ) : null}
        </dialog>
        {deleting ? (
          <CampaignRemovalDialog
            key={deleting.id}
            card={deleting}
            month={data.month}
            close={() => setDeleting(null)}
            removed={campaignRemoved}
            refresh={refreshCampaigns}
          />
        ) : null}
        {reusing ? (
          <ReuseDialog
            key={reusing.id}
            card={reusing}
            cards={data.cards}
            closed={data.closed}
            today={data.today}
            timezone={data.timezone}
            audiences={segments}
            onMade={addSegment}
            close={() => {
              setReusing(null)
              origin.current?.focus()
            }}
          />
        ) : null}
        {referenceCampaign ? (
          <ReferenceCampaignModal
            campaignId={referenceCampaign}
            appearance="campaigns"
            onSwap={
              data.owner
                ? (edits, reference) => {
                    setReferenceCampaign(null)
                    setSeed({
                      ...(reference ? { mode: 'steal', reference } : {}),
                      title: edits.subject,
                      brief: edits.preview || edits.subject,
                      prefill: edits.preview || edits.subject,
                      time: edits.time,
                      audience: edits.audience
                    })
                    setDirect(!!reference)
                    open('single', edits.date || data.today, undefined, {
                      gallery: reference ? undefined : true,
                      reference
                    })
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
          className={`campaign-dialog ${openingClaude ? 'campaign-claude-opening' : pickReference || isSteal ? 'campaign-library-dialog' : opening?.mode === 'sequence' && !direct ? 'campaign-sequence-dialog' : opening?.mode === 'month' ? 'campaign-month-dialog' : sending ? sendDialog : 'campaign-single-dialog'}`}
          aria-labelledby="campaign-dialog-title"
          onCancel={(e) => {
            e.preventDefault()
            dismissPlanner()
          }}
          onKeyDown={(event) => {
            // Chromium clears a focused search input before cancelling its dialog.
            if (
              event.key === 'Escape' &&
              !event.nativeEvent.isComposing &&
              event.target instanceof HTMLInputElement &&
              event.target.type === 'search'
            ) {
              event.preventDefault()
              close()
            }
          }}
          onClick={(e) => {
            // A slip of the mouse must not end a chat he is in.
            if (
              clickedBackdrop(e) &&
              !(sending && (send.log.length || send.step > 1))
            )
              dismissPlanner()
          }}
        >
          {openingClaude ? (
            <>
              <header className="campaign-dialog-header">
                <h2 id="campaign-dialog-title">Claude is opening</h2>
                <button
                  type="button"
                  className="campaign-icon-button"
                  aria-label="Close Claude handoff"
                  onClick={dismissPlanner}
                >
                  <X size={22} />
                </button>
              </header>
              <StealHandoff
                id={openingClaude}
                immediate
                standalone
                track={dismissPlanner}
              />
            </>
          ) : opening ? (
            <>
              {opening.mode === 'sequence' && !direct ? (
                <h2 className="sr-only" id="campaign-dialog-title">
                  {titles.sequence}
                </h2>
              ) : (
                <header className="campaign-dialog-header">
                  <h2 id="campaign-dialog-title">
                    {pickReference
                      ? holiday
                        ? 'Holiday designs'
                        : 'Steal an email'
                      : isSteal && direct
                        ? 'Steal this email'
                        : opening.mode === 'month'
                          ? 'Plan ' +
                            monthPlanTitle.format(
                              new Date(opening.date + 'T12:00:00Z')
                            )
                          : titles[opening.mode]}
                  </h2>
                  {opening.mode === 'month' ? (
                    <MonthPlanSteps
                      current={
                        monthPlan && designing
                          ? 3
                          : opening.chat || monthChat
                            ? 2
                            : 1
                      }
                    />
                  ) : null}
                  {sending ||
                  (opening.mode === 'single' && !direct && !pickReference) ? (
                    <StealSteps
                      stage={
                        !sending
                          ? 1
                          : (sendAnswers.channel === 'email_text' &&
                            send.step === 3
                              ? 2
                              : send.step) +
                            (send.built ? (send.finished ? 2 : 1) : 0)
                      }
                      journey="send"
                      text={sending && sendAnswers.channel === 'email_text'}
                    />
                  ) : null}
                  <button
                    type="button"
                    className="campaign-icon-button"
                    aria-label="Close campaign planner"
                    onClick={close}
                  >
                    <X size={22} />
                  </button>
                </header>
              )}
              {pickReference ? <StealSteps stage={1} /> : null}
              {pickReference && holiday && data.owner ? (
                <HolidayOffer
                  key={`${opening.date} ${holiday}`}
                  holiday={holiday}
                  date={opening.date}
                  value={holidayOffer}
                  onChange={setHolidayOffer}
                />
              ) : null}
              {data.owner &&
              chat?.kind === 'unread' &&
              opening.mode === 'single' &&
              !direct &&
              !sending &&
              !pickReference ? (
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
              {sequence && data.owner ? (
                <div
                  hidden={direct}
                  className={direct ? undefined : 'campaign-sequence-stage'}
                >
                  {sequence}
                </div>
              ) : null}
              {readingSession || (sending && !session.ready) ? (
                <LoadingSignal words="Opening your saved email" compact />
              ) : resumeError ? (
                <p role="alert">{resumeError}</p>
              ) : audienceProblem ? (
                <p role="alert" className="campaign-modal-error">
                  {audienceProblem}{' '}
                  <Link href="/audiences?tab=segments">Back to Audiences</Link>
                </p>
              ) : pickReference ? (
                <DesignFinder
                  key={holiday}
                  gallery
                  autoBrowse
                  holiday={holiday}
                  holidayDate={opening.date}
                  initialQuery={galleryQuery}
                  choose={(design) => {
                    setChosenDesign(design)
                    setSeed((existing) => ({
                      ...(holiday
                        ? holidaySeed(holiday, opening.date, data.today)
                        : {}),
                      ...existing,
                      ...(holiday ? holidayOffer : {}),
                      mode: 'steal',
                      reference: design.id,
                      channel: 'email_design',
                      title:
                        existing?.title ??
                        (holiday
                          ? holidaySeed(holiday, opening.date, data.today).title
                          : design.subject.slice(0, 120))
                    }))
                    setDirect(data.owner)
                    open('single', opening.date, undefined, {
                      reference: design.id,
                      audience: opening.audience,
                      holiday: opening.holiday
                    })
                  }}
                />
              ) : sending ? (
                <>
                  {session.error ? (
                    <p role="alert">
                      {session.error}{' '}
                      <button
                        type="button"
                        className="campaign-text-button"
                        onClick={session.retry}
                      >
                        Retry saving
                      </button>
                    </p>
                  ) : null}
                  <SendChat
                    talk={send}
                    answers={sendAnswers}
                    today={data.today}
                    asked={opening.audience?.name}
                    change={changeSend}
                    ready={(answers, products) => {
                      if (answers.channel === 'email_text')
                        checkSend(answers, products, null)
                      else if (send.design)
                        checkSend(answers, products, send.design)
                      else
                        setSend((s) => ({
                          ...s,
                          step: 2,
                          beside: 2,
                          answers,
                          products
                        }))
                    }}
                    design={
                      [chosenDesign, ...data.references].find(
                        (design) => design && design.id === send.design
                      )?.subject ?? null
                    }
                    toDesigns={toDesigns}
                    built={send.built}
                    building={send.building}
                    restart={() => {
                      session.clear()
                      setChosenDesign(null)
                      setSend(newSend)
                    }}
                    designs={
                      <>
                        <DesignFinder
                          key={sendAnswers.holiday?.name ?? designsLike}
                          gallery
                          autoBrowse
                          like={designsLike}
                          holiday={sendAnswers.holiday?.name}
                          holidayDate={sendAnswers.holiday?.date}
                          action="Use this design"
                          choose={(design) => {
                            setChosenDesign(design)
                            checkSend(sendAnswers, send.products, design.id)
                          }}
                        />
                        <button
                          type="button"
                          className="campaign-text-button"
                          onClick={() =>
                            checkSend(asText(sendAnswers), send.products, null)
                          }
                        >
                          Send a text email, without a design
                        </button>
                      </>
                    }
                    check={
                      send.step === 3 || send.beside === 3 ? setupPanel : null
                    }
                  />
                </>
              ) : direct ? (
                setupPanel
              ) : sequence && data.owner ? null : chat?.kind === 'unread' ? (
                <p role="alert" className="campaign-modal-error">
                  {chat.reason}
                </p>
              ) : chat?.kind === 'ready' ? (
                <OlderIdeasContext.Provider value={olderIdeas}>
                  <CampaignPlanReviewContext.Provider
                    value={
                      data.owner
                        ? (proposed) => {
                            // The day he moved this idea to on the calendar.
                            const moved = data.cards.find(
                              (c) =>
                                c.move?.kind === 'plan' &&
                                c.chat === opening.chat &&
                                c.title === proposed.title &&
                                c.planned === proposed.date
                            )?.date
                            const planned = {
                              ...proposed,
                              date: moved ?? proposed.date
                            }
                            setSeed({
                              mode: 'single',
                              title: planned.title,
                              brief: planned.goal,
                              channel: planned.channel,
                              date:
                                planned.date < data.today
                                  ? data.today
                                  : planned.date,
                              reference: planned.reference,
                              // News for customers: no product to choose.
                              ...(planned.update &&
                              planned.channel === 'email_text'
                                ? { messageOnly: true as const }
                                : {})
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
                    <PlanBesideChat.Provider value={!!monthPlan}>
                      <Conversation
                        key={chat.open?.id ?? openingQuery(opening)}
                        view={chat}
                        assistant="GROS"
                        embedded={{
                          base: modalBase,
                          context: monthPlan
                            ? `${openingContext(opening)}\n${planContext(monthPlan.plan.campaigns)}`
                            : openingContext(opening),
                          compact:
                            !!monthPlan ||
                            (opening.mode === 'single' && !opening.reference),
                          revision: !!monthPlan,
                          introStartsConversation: opening.mode === 'month',
                          title:
                            opening.mode === 'month'
                              ? 'What should the plan include?'
                              : opening.mode === 'sequence'
                                ? `Let’s plan your ${findPlaybook(opening.purpose)?.name.toLowerCase() ?? 'launch'}.`
                                : 'What should we send?'
                        }}
                        intro={
                          !chat.open && opening.mode === 'month' ? (
                            <MonthPlanIntro
                              month={opening.date.slice(0, 7)}
                              today={data.today}
                              holidays={data.holidays?.dates ?? []}
                              owner={data.owner}
                            />
                          ) : !chat.open && sequence ? (
                            sequence
                          ) : !chat.open && opening.reference ? (
                            <PlanningIntro
                              opening={opening}
                              references={setupReferences}
                              holidays={upcomingHolidays}
                            />
                          ) : undefined
                        }
                        proposals={
                          chat.open?.proposals.length ? (
                            <ProposalsCard proposals={chat.open.proposals} />
                          ) : null
                        }
                        panelLabel="Your plan"
                        hold={holding}
                        panel={
                          opening.mode === 'month'
                            ? (working) =>
                                monthPlan && monthChat ? (
                                  <MonthBoard
                                    {...monthPlan}
                                    replaces={
                                      !!olderIdeas?.has(
                                        planMonth(monthPlan.plan.campaigns)
                                      )
                                    }
                                    chat={monthChat.id}
                                    today={data.today}
                                    days={{
                                      from: opening.date,
                                      to:
                                        monthDays(opening.date.slice(0, 7))
                                          .filter((d) => d.current)
                                          .at(-1)?.date ?? opening.date
                                    }}
                                    cards={data.cards}
                                    working={working}
                                    // An older page of the chat holds an older plan.
                                    owner={data.owner && !monthChat.paged}
                                    hold={setHolding}
                                    designing={designing}
                                    setDesigning={setDesigning}
                                    refresh={refreshCampaigns}
                                    onDone={close}
                                  />
                                ) : null
                            : undefined
                        }
                      />
                    </PlanBesideChat.Provider>
                  </CampaignPlanReviewContext.Provider>
                </OlderIdeasContext.Provider>
              ) : (
                <LoadingSignal
                  words={
                    opening.mode === 'month'
                      ? 'Opening your plan'
                      : 'Opening GROS'
                  }
                  compact
                />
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
            if (clickedBackdrop(e)) setSelected(null)
          }}
        >
          {selected ? (
            <CampaignWindow
              key={selected.id}
              card={selected}
              close={() => {
                setSelected(null)
                origin.current?.focus()
              }}
              controls={
                data.owner &&
                selected.state !== 'sent' &&
                selected.href.startsWith('/plan/email/') ? (
                  <BuildDeliveryControl build={selected.id} />
                ) : null
              }
              actions={
                <>
                  {data.owner && mover.canMove(selected) ? (
                    <button
                      type="button"
                      className="campaign-text-button"
                      onClick={() => startMove(selected)}
                    >
                      Move to another day
                    </button>
                  ) : null}
                  {selected.state === 'sent' ? (
                    <SentCampaignActions
                      card={selected}
                      reuse={
                        data.owner &&
                        selected.klaviyoMessageId &&
                        selected.klaviyoCampaignId &&
                        selected.channel !== 'sms'
                          ? () => {
                              setReusing(selected)
                              setSelected(null)
                            }
                          : undefined
                      }
                    />
                  ) : selected.chat ? (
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
                    <Link
                      className="campaign-button"
                      href={selected.href as Route}
                    >
                      Open campaign <ArrowRight size={18} />
                    </Link>
                  )}
                </>
              }
            />
          ) : null}
        </dialog>
      </AppPage>
    </div>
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
          `Help me plan ${opening.mode === 'sequence' ? `a campaign sequence around ${date}` : `a campaign for ${date}`}.${brief.trim() ? `\n\n${brief.trim()}` : ''}`,
          `Requested date: ${date}. Purpose: ${kind}. Format: ${channel}. Creative direction: ${direction}.${reference ? ` Chosen reference: ${reference}.` : ''}\nSaved calendar opportunities: ${holidays.join('; ') || 'Read the holiday calendar tool.'}\nUse real brand and audience information and propose a dated plan for review.${audienceContext(opening.audience)}`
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
      <div className="campaign-modal-footer">
        <button type="submit" className="campaign-button">
          Plan with GROS <ArrowRight size={18} />
        </button>
      </div>
    </form>
  )
}
