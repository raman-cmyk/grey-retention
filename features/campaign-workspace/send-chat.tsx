'use client'
import { RuleOfferCard } from '@/features/brand-rules/offer-card'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { Route } from 'next'
import { RotateCcw } from 'lucide-react'
import { ChatBar, chatBarButton } from '@/components/ui/chat-bar'
import { ChatSplit } from '@/components/ui/chat-split'
import { klaviyoMissing } from '@/features/needs/missing'
import { needDefinitions } from '@/features/needs/registry'
import { askAssistant } from '@/features/gros/agent-action'
import type { TurnStatus } from '@/features/gros/agent-contract'
import { readAnswer } from '@/features/gros/answer'
import { MarkdownText } from '@/features/gros/answer-body'
import {
  MakeHeardSegment,
  SegmentMaker,
  useMaking,
  useSegmentPeople,
  type SegmentMaking
} from '@/features/segments/segment-maker'
import type { MadeSegment } from '@/features/segments/service'
import {
  applyHeard,
  askAgain,
  byHand,
  confirmed,
  detailDone,
  freshLetter,
  fullLog,
  isAnswered,
  makingText,
  messageRoom,
  messageQuestion,
  neededLog,
  nextQuestion,
  offersFor,
  questionText,
  reopened,
  sendContext,
  topicOf,
  typedMessage,
  usableAnswers,
  withoutProducts,
  asText,
  type SendAnswers,
  type SendLine,
  type SendQuestion
} from './send-brief'
import { parseExpiry } from '@/features/offers/fields'
import { addDiscountCode, makeDiscountCode } from '@/features/offers/actions'
import type { StoreCodes } from '@/features/shopify/make-code'
import { AddCode, type CodeWay } from './add-code'
import { saysMessage } from './sequence-questions'
import { ProductTile } from './product-tile'
import { setupCall } from './setup-client'
import { setupNeedOf } from './setup-contract'
import {
  bestSellers,
  mostSetupProducts,
  type SetupProduct
} from './setup-defaults'

export type SendStore = {
  timezone: string
  products: SetupProduct[]
  audiences: { id: string; label: string }[]
  offers: { code: string; percent: number; expiresAt?: string | null }[]
  offersUnread?: boolean
  maxDiscountPercent?: number | null
  /** OFFER-CODES-001: whether GROS can make a code in his store. */
  storeCodes?: StoreCodes
}
type Options = SendStore
const productsShown = 6
/** Leaves room for the store's lists GROS needs with every message. */
const typedLimit = 1000

/** As much of his words as a segment can be described with. */
const segmentWords = (who: string) => who.trim().slice(0, 500)

/** The part of "Send an email" the chat reads and changes. */
export type SendTalk = {
  /** 1 the questions, 2 Pick a design, 3 Check and build. */
  step: 1 | 2 | 3
  /**
   * CHAT-ROOM-001: what stays on the left while he changes an answer in the
   * chat on the right, once he has been at that step.
   */
  beside?: 2 | 3
  answers: SendAnswers
  products: SetupProduct[]
  log: SendLine[]
  /** The saved GROS chat his typed words go to. */
  chat: string | null
  /** A typed message GROS is answering. */
  ask: {
    request: string
    text: string
    turn: string | null
    /** His answer to a question only this email needs. */
    detail?: true
  } | null
  /** GROS-ASK-003: what to change in the written email he is reading. */
  rewrite: { id: string; ask: string } | null
}

/**
 * CAMP-SEND-001: "Send an email" is a chat with GROS. GROS asks one thing at
 * a time and every choice is a card in the chat; he can also just type. The
 * cards lead, so nothing is chosen or shown as confirmed before he says so.
 */
export function SendChat({
  talk,
  answers: given,
  today,
  asked,
  change,
  ready,
  designs,
  design,
  toDesigns,
  check,
  built = false,
  building = false,
  restart,
  done,
  notice,
  choices,
  onMessages,
  known,
  onStore
}: {
  talk: SendTalk
  /** His answers, with the day and audience he came from filled in. */
  answers: SendAnswers
  today: string
  /** The Klaviyo segment he came from. */
  asked?: string
  change: (update: (talk: SendTalk) => Partial<SendTalk>) => void
  /** Every question is answered. */
  ready?: (answers: SendAnswers, products: SetupProduct[]) => void
  designs?: ReactNode
  /** The name of the design he chose. */
  design?: string | null
  toDesigns?: () => void
  check?: ReactNode
  /** The build has started: his answers can no longer change. */
  built?: boolean
  /** It is being saved or built right now. */
  building?: boolean
  /** Forgets every answer. */
  restart: () => void
  /** CAMP-SEQ-CHAT-001: the chat only asks; this is said at the end. */
  done?: string
  /** CAMP-SEQ-CHAT-002: a problem GROS tells him about before going on. */
  notice?: {
    text: string
    choices: {
      label: string
      choose: () => void
      /** His typed words mean this choice. */
      says?: (words: string) => boolean
    }[]
  }
  /** CAMP-SEQ-PLAN-001: quick answers under `done`. */
  choices?: { label: string; choose: () => void }[]
  /** He wants messages out of the plan, or back in; answers what was done. */
  onMessages?: (
    asked: { remove: string[]; back: string[] },
    /** His answers with a new date he gave in the same words. */
    given?: SendAnswers
  ) => string
  /** Read before in this window: a segment made there can still be new. */
  known?: SendStore | null
  /** What the store has, once it is read and after he makes a segment. */
  onStore?: (store: SendStore) => void
}) {
  const [options, setOptions] = useState<Options | null>(null)
  const [unread, setUnread] = useState<{
    message: string
    fix?: { href: Route; label: string }
  } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [progress, setProgress] = useState('')
  /** The segment made in this chat: its people are counted while he goes on. */
  const [madeId, setMadeId] = useState<string>()
  const people = useSegmentPeople(madeId)
  /** A segment made here joins the choices and gets counted. */
  const madeHere = (segment: MadeSegment) => {
    setMadeId(segment.id)
    setOptions((now) =>
      now
        ? {
            ...now,
            audiences: [
              ...now.audiences.filter(({ id }) => id !== segment.id),
              segment
            ]
          }
        : now
    )
  }
  /** Held here, not on the card: he can type or change while it runs. */
  const making = useMaking('email', madeHere)
  const earlier = useRef(known)
  const told = useRef(onStore)
  useEffect(() => {
    told.current = onStore
  })
  // Also after he makes a segment: the window around the chat must know it.
  useEffect(() => {
    if (options) told.current?.(options)
  }, [options])
  useEffect(() => {
    let live = true
    setupCall<{ options: Options }>({ op: 'options' }).then(
      (read) => {
        if (!live) return
        const { audiences } = read.options
        const before = earlier.current?.audiences ?? []
        setOptions({
          ...read.options,
          audiences: [
            ...audiences,
            ...before.filter(({ id }) => !audiences.some((a) => a.id === id))
          ]
        })
      },
      (e: unknown) => {
        if (!live) return
        const fix = setupNeedOf(e) === 'klaviyo' ? klaviyoMissing().fix : null
        setUnread({
          message:
            e instanceof Error ? e.message : 'Your store could not be read.',
          ...(fix ? { fix } : {})
        })
      }
    )
    return () => {
      live = false
    }
  }, [attempt])
  const readAgain = () => {
    setUnread(null)
    setAttempt((n) => n + 1)
  }

  // A fix opens in its own tab, so his answers stay. Read again on return.
  const away = useRef(false)
  useEffect(() => {
    const back = () => {
      if (!away.current) return
      away.current = false
      setUnread(null)
      setAttempt((n) => n + 1)
    }
    window.addEventListener('focus', back)
    return () => window.removeEventListener('focus', back)
  }, [])
  const fixLink = (href: string, label: string) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      onClick={() => {
        away.current = true
      }}
    >
      {label}
    </a>
  )

  const products = options ? bestSellers(options.products) : talk.products
  const offersOn = (at: SendAnswers) => offersFor(options?.offers ?? [], at)
  const offers = offersOn(given)
  const store = { products, audiences: options?.audiences ?? [], offers }
  /** A code that ends before a new date is asked again. */
  const usable = (next: SendAnswers) =>
    options ? usableAnswers(next, { ...store, offers: offersOn(next) }) : next
  const answers = usable(given)
  const log = neededLog(
    talk.step > 1 ? fullLog(talk.log, answers) : talk.log,
    answers
  )
  // An answer the store lost is asked again, also while he picks a design.
  const question =
    notice || talk.step === 3 || (talk.step === 2 && !options)
      ? undefined
      : nextQuestion(log, answers)
  const step = question ? 1 : talk.step
  const locked = built || building
  const thinking = talk.ask

  function answer(
    asking: SendQuestion,
    patch: Partial<SendAnswers>,
    /** What GROS did for this answer. */
    note?: string
  ) {
    setError('')
    const next = freshLetter(answers, {
      ...answers,
      // The new code he spoke of is made, or he chose something else.
      ...(asking === 'offer' ? { newCode: undefined } : {}),
      ...(asking === 'audience' && patch.audience !== answers.audience
        ? { audienceRules: undefined }
        : {}),
      ...patch
    })
    const settled = confirmed(
      log,
      asking,
      // GROS did it himself: no question he was asked.
      !!note,
      questionText(asking, answers)
    )
    const lines: SendLine[] = note
      ? [...settled, { from: 'gros', text: note }]
      : settled
    change(() => ({ step: 1, answers: next, log: lines }))
    if (!nextQuestion(lines, usable(next))) ready?.(next, products)
  }

  /** The last thing he typed, when GROS made nothing of it. */
  const unheard = log.findLast(
    (line) => 'from' in line && line.from === 'you' && !line.quick
  )
  /** GROS-ASK-004: GROS can't answer, or takes too long: his words, his picks. */
  function goByHand(words: string) {
    setProgress('')
    setError('')
    const room = messageRoom(answers)
    if (words.length > room) {
      setText(words)
      setError(`Keep it under ${room} characters.`)
      change(() => ({ ask: null }))
      return
    }
    change(() => ({
      ask: null,
      step: 1,
      answers: byHand(answers, words),
      log: confirmed(confirmed(log, 'topic', true), 'message', true)
    }))
  }
  function skipDetail() {
    setError('')
    const next = detailDone(answers)
    const lines: SendLine[] = [
      ...log,
      { from: 'gros', text: questionText('detail', answers) },
      { from: 'you', text: 'Skip', quick: true }
    ]
    change(() => ({ step: 1, answers: next, log: lines }))
    if (!nextQuestion(lines, usable(next))) ready?.(next, products)
  }

  /** The code he just added, until the store's list has it. */
  const newCode = useRef<string | null>(null)
  /** Saves a code of his store, or makes a new one there, and chooses it. */
  async function addCode(form: FormData, way: CodeWay) {
    const code = String(form.get('code')).trim()
    const tooShort = `${code} ends before your last message goes out.`
    const lastDay = String(form.get('expires') ?? '')
    const has = options?.offers.find(
      (o) => o.code.toUpperCase() === code.toUpperCase()
    )
    // Never another discount than the one on the card.
    if (
      way === 'make' &&
      has &&
      (has.percent !== Number(form.get('percent')) ||
        (has.expiresAt ?? null) !== parseExpiry(lastDay, options?.timezone))
    )
      return `You already have ${has.code}, for ${has.percent}% off. Choose another name.`
    if (offers.some((o) => o.code === code)) {
      answer('offer', { offer: code })
      return null
    }
    if (options?.offers.some((o) => o.code === code)) return tooShort
    // Nothing is made in his store that this could not use.
    if (
      way === 'make' &&
      lastDay &&
      !offersFor([{ expiresAt: lastDay }], given).length
    )
      return 'That last day is before your last message goes out. Choose a later one.'
    const result = await (way === 'make' ? makeDiscountCode : addDiscountCode)(
      {},
      form
    )
    if (result.error) return result.error
    const read = await setupCall<{ options: Options }>({ op: 'options' }).then(
      (r) => r.options,
      () => null
    )
    if (!read)
      return `${code} is saved, but your codes could not be read again. Close this and choose it in a moment.`
    const listed = read.offers.some((o) => o.code === code)
    const fits = offersFor(read.offers, given).some((o) => o.code === code)
    if (fits) newCode.current = code
    setOptions((now) => ({
      ...read,
      // A segment made here can still be on its way to the list.
      audiences: now?.audiences ?? read.audiences
    }))
    return fits
      ? null
      : listed
        ? tooShort
        : (result.message ?? `${code} is saved, but it can’t be used yet.`)
  }

  const heardWho = segmentWords(answers.who ?? '')
  const makeHeard = (who: string) => making.make(segmentWords(who))
  // The segment of the group he asked for answers who, once and only when he
  // did not choose another. One that matches nobody is asked again.
  const settle = useRef(answer)
  useEffect(() => {
    settle.current = answer
  })
  useEffect(() => {
    const code = newCode.current
    if (!code || thinking) return
    if (question !== 'offer') {
      // He answered it another way while the code was saved.
      newCode.current = null
      return
    }
    if (!offers.some((o) => o.code === code)) return
    newCode.current = null
    settle.current('offer', { offer: code })
  })
  const settled = useRef<{ chosen?: string; empty?: string }>({})
  useEffect(() => {
    const { made, read } = making
    if (!made || !read || thinking || locked) return
    if (settled.current.chosen !== made.id) {
      if (!store.audiences.some(({ id }) => id === made.id)) return
      settled.current.chosen = made.id
      if (answers.audience || read.text !== heardWho) return
      const { who, not } = read.proposal
      settle.current(
        'audience',
        { audience: made.id, audienceRules: { who, not } },
        `I made “${made.label}” in Klaviyo: people who ${who.join(' and ')}${not.length ? `, but not people who ${not.join(' or ')}` : ''}.`
      )
    } else if (
      people === 0 &&
      madeId === made.id &&
      answers.audience === made.id &&
      settled.current.empty !== made.id
    ) {
      settled.current.empty = made.id
      change(() => ({
        step: 1,
        answers: { ...answers, audience: '' },
        log: [
          ...reopened(log, 'audience'),
          {
            from: 'gros',
            text: `Nobody matches “${made.label}” right now. Choose another group, or tell me who.`
          }
        ]
      }))
    }
  })

  // Follows a typed message until GROS answered it, also after a reopen.
  const latest = useRef({
    answers,
    log,
    store,
    step: talk.step,
    usable,
    makeHeard
  })
  useEffect(() => {
    latest.current = {
      answers,
      log,
      store,
      step: talk.step,
      usable,
      makeHeard
    }
  })
  const turn = thinking?.turn ?? null
  // A question to GROS is never his answer to the card.
  const asking = !!thinking?.text.endsWith('?')
  const answering = !!thinking?.detail
  const finish = useRef(ready)
  const planned = useRef(onMessages)
  useEffect(() => {
    finish.current = ready
    planned.current = onMessages
  })
  useEffect(() => {
    if (!turn || !options) return
    let live = true
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const response = await fetch(`/api/v1/gros/turns/${turn}`, {
          cache: 'no-store'
        })
        if (!response.ok) throw new Error('reply_unavailable')
        const state = (await response.json()) as TurnStatus
        if (!live) return
        setError('')
        setProgress(state.progress)
        if (state.status === 'succeeded' || state.status === 'failed') {
          const now = latest.current
          const failed = state.status === 'failed'
          // A question back to GROS is no answer: it stays open.
          const before =
            answering && !failed && !asking
              ? detailDone(now.answers)
              : now.answers
          const reply = state.body ? readAnswer(state.body) : null
          const words = reply
            ? reply.blocks
                .flatMap((b) => (b.type === 'text' ? b.text : []))
                .join('\n\n')
            : (state.body ?? 'I could not answer that just now. Try again.')
          const heard =
            state.status === 'succeeded' && reply?.campaignUi?.type === 'email'
              ? applyHeard(
                  before,
                  now.log,
                  reply.campaignUi,
                  { ...now.store, offers: options!.offers },
                  today,
                  !asking
                )
              : {
                  answers: before,
                  log: now.log,
                  changed: [],
                  restyled: false,
                  rewrite: null
                }
          // A new question of GROS also brings him back to the questions.
          const open = nextQuestion(heard.log, now.usable(heard.answers))
          const moved =
            heard.changed.length > 0 || heard.restyled || (!!open && !failed)
          // The app takes messages out and says so, never the model.
          const asked =
            !failed && reply?.campaignUi?.type === 'email'
              ? reply.campaignUi.messages
              : null
          const done =
            asked && (asked.remove.length || asked.back.length)
              ? planned.current?.(asked, heard.answers)
              : undefined
          const lines: SendLine[] = [
            ...heard.log,
            { from: 'gros', text: words, rule: reply?.rule },
            ...(done ? [{ from: 'gros' as const, text: done }] : [])
          ]
          setProgress('')
          // He named a group without a segment himself: GROS makes it now.
          if (
            !asking &&
            heard.answers.who &&
            !heard.answers.audience &&
            heard.changed.includes('audience')
          )
            void now.makeHeard(heard.answers.who)
          change((t) => ({
            ask: null,
            log: lines,
            answers: heard.answers,
            step: moved ? 1 : t.step,
            ...(heard.rewrite
              ? {
                  // Asked while the last change waits: both are done.
                  rewrite: {
                    id: state.id,
                    ask: [t.rewrite?.ask, heard.rewrite]
                      .filter(Boolean)
                      .join('. ')
                      .slice(-300)
                  }
                }
              : {})
          }))
          if (!open && (moved || now.step === 1))
            finish.current?.(heard.answers, now.store.products)
          return
        }
        if (state.canResume)
          await fetch(`/api/v1/gros/turns/${turn}`, { method: 'POST' })
      } catch {
        if (live) setError('The connection was interrupted. Reconnecting…')
      }
      if (live) timer = setTimeout(poll, 1500)
    }
    void poll()
    return () => {
      live = false
      clearTimeout(timer)
    }
    // `change` only sets state, so a new one never restarts the reading.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn, !options, today, asking])

  async function say(words = text.trim(), quick = false) {
    if (!words || thinking || locked || !options) return
    setError('')
    const choice = notice?.choices.find(({ says }) => says?.(words))
    if (choice) {
      setText('')
      choice.choose()
      return
    }
    const message =
      onMessages && saysMessage(words, answers.sequence?.messages ?? [])
    if (message) {
      setText('')
      const text = onMessages({
        remove: message.out ? [message.title] : [],
        back: message.out ? [] : [message.title]
      })
      change(() => ({
        log: [
          ...log,
          { from: 'you', text: words, quick: true },
          { from: 'gros', text }
        ]
      }))
      return
    }
    const own =
      // GROS reads what he wants to say: "next Friday" becomes a date.
      question === 'message' && (answers.topic || answers.sequence)
        ? typedMessage(
            words,
            messageQuestion(answers).required,
            !!answers.sequence
          )
        : null
    if (own !== null) {
      const room = messageRoom(answers)
      if (own.length > room) {
        setError(`Keep it under ${room} characters.`)
        return
      }
      setText('')
      answer('message', { message: own })
      return
    }
    const request = crypto.randomUUID()
    const before = log
    // Asked and answered only once GROS has read it.
    const detail = question === 'detail' ? { detail: true as const } : {}
    const mine = (t: SendTalk) => t.ask?.request === request
    setText('')
    setProgress('')
    change(() => ({
      log: [
        ...before,
        // What only this email needs reads on in the chat, like any talk.
        ...(question === 'detail'
          ? [{ from: 'gros' as const, text: questionText('detail', answers) }]
          : []),
        { from: 'you', text: words, ...(quick ? { quick } : {}) }
      ],
      ask: { request, text: words, turn: null, ...detail }
    }))
    const failed = (message: string) => {
      change((t) => (mine(t) ? { ask: null, log: before } : {}))
      setText(words)
      setError(message)
    }
    try {
      const saved = await askAssistant({
        chat: talk.chat,
        question: words,
        context: sendContext(
          answers,
          {
            ...store,
            storeCodes: options?.storeCodes,
            maxDiscountPercent: options?.maxDiscountPercent
          },
          notice
            ? `${notice.text} He presses his choice on the card, or tells you here.`
            : question
              ? questionText(question, answers)
              : answers.sequence
                ? 'Does he want to change anything in this plan?'
                : step === 2
                  ? 'Which design should this email follow? He picks it on the card.'
                  : answers.channel === 'email_text'
                    ? 'He is reading the written email on the card, and creates it there. Does he want anything different?'
                    : 'Is everything right? He checks it and starts the build on the card.'
        ),
        campaign: null,
        attachments: [],
        request
      })
      if ('error' in saved) failed(saved.error)
      else
        change((t) =>
          mine(t)
            ? {
                chat: saved.chat,
                ask: { request, text: words, turn: saved.turn, ...detail }
              }
            : {}
        )
    } catch {
      failed('Your message could not be sent. Try again.')
    }
  }

  const end = useRef<HTMLDivElement>(null)
  const lines = log.length
  useEffect(() => {
    const chat = end.current?.parentElement
    if (chat) chat.scrollTop = chat.scrollHeight
  }, [lines, step, question, thinking, notice?.text, choices?.length])
  /** The designs or the check: big, on the left of the chat. */
  const beside = step > 1 ? step : talk.beside
  const big = beside === 2 ? designs : beside === 3 ? check : null
  const bigTop = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Check starts at its top, however far he scrolled in the designs.
    const panel = bigTop.current?.parentElement
    if (panel) panel.scrollTop = 0
  }, [beside])

  const said = (q: SendQuestion): string => {
    switch (q) {
      case 'topic':
        return (
          answers.title ??
          topicOf(answers)?.label ??
          (answers.message.trim().slice(0, 60) || 'Your email')
        )
      case 'products':
        return products
          .filter(({ id }) => answers.productIds.includes(id))
          .map(({ title }) => title)
          .join(', ')
      case 'offer': {
        const offer = offers.find(({ code }) => code === answers.offer)
        return offer
          ? `${offer.percent}% off · ${offer.code}`
          : (answers.offer ??
              (answers.topic || answers.sequence ? 'No code' : 'No discount'))
      }
      case 'message':
        return answers.message.trim() || 'Nothing special'
      case 'audience':
        return `${
          options?.audiences.find(({ id }) => id === answers.audience)?.label ??
          asked ??
          answers.who ??
          'Your audience'
        }${
          !madeId || madeId !== answers.audience || people == null
            ? ''
            : people === 0
              ? ' · nobody matches right now'
              : ` · ${people.toLocaleString('en-US')} ${people === 1 ? 'person' : 'people'}`
        }`
      case 'date':
        return `${dayLabel(answers.date)}, ${answers.time}`
      // Its answer is in the chat itself.
      case 'detail':
        return ''
    }
  }
  const reopen = (q: SendQuestion) =>
    change(() => ({
      step: 1,
      answers: askAgain(answers, q),
      log: reopened(log, q)
    }))
  const heard = log.flatMap((line) =>
    'answer' in line && line.heard && line.answer !== question
      ? [line.answer]
      : []
  )
  const heardLabel = (q: SendQuestion) =>
    (q === 'date' && answers.sequence?.anchor) || heardLabels[q]
  const lostOffer =
    question === 'offer' && !!given.offer && answers.offer === undefined
  const ask = question ? (
    <SendCard
      // Its own choices start again when GROS filled something in.
      key={`${question}:${talk.log.length}`}
      question={question}
      answers={answers}
      options={options}
      products={products}
      offers={offers}
      today={today}
      asked={given.audience && !answers.audience ? asked : undefined}
      fixLink={fixLink}
      answer={(patch, note) => answer(question, patch, note)}
      onMade={madeHere}
      making={making}
      heard={making.read?.text === heardWho && !!making.made}
      make={() => void makeHeard(answers.who ?? '')}
      addCode={addCode}
      say={(words) => void say(words, true)}
      skip={skipDetail}
      byHand={
        unheard && 'from' in unheard ? () => goByHand(unheard.text) : undefined
      }
    />
  ) : null
  /** Answered in his own words, not with what the store has. */
  const typedOnly = question === 'topic' || question === 'detail'
  const opening = question === 'topic' && !log.length
  const last = log.at(-1)
  /** GROS just asked him something itself: that is the question now. */
  const inTalk =
    question === 'topic' &&
    !isAnswered('topic', answers) &&
    !!last &&
    'from' in last &&
    last.from === 'gros'
  const conversation = (
    <section className="campaign-send-chat" aria-label="Chat with GROS">
      <div className="campaign-send-log">
        <ol className="campaign-conversation-messages" aria-label="Messages">
          {log.map((line, index) =>
            'answer' in line ? (
              // What he said himself was no question: it is in the list below.
              line.answer === question || line.heard ? null : (
                <Exchange
                  key={line.answer}
                  asked={line.asked ?? questionText(line.answer, answers)}
                  said={said(line.answer)}
                  edit={
                    locked || thinking ? undefined : () => reopen(line.answer)
                  }
                />
              )
            ) : (
              <li
                key={index}
                className={
                  line.from === 'you'
                    ? 'campaign-conversation-user'
                    : 'campaign-conversation-bubble'
                }
              >
                <span className="sr-only">
                  {line.from === 'you' ? 'You: ' : 'GROS: '}
                </span>
                {line.from === 'you' ? (
                  line.text
                ) : (
                  <>
                    <MarkdownText text={line.text} />
                    {line.rule ? <RuleOfferCard offer={line.rule} /> : null}
                  </>
                )}
              </li>
            )
          )}
          {heard.length && step !== 3 ? (
            <li className="campaign-send-heard">
              <dl
                aria-label={
                  answers.sequence ? 'Your launch so far' : 'Your email so far'
                }
              >
                {heard.map((q) => (
                  <div key={q}>
                    <dt>{heardLabel(q)}</dt>
                    <dd>{said(q)}</dd>
                    {locked || thinking ? null : (
                      <button
                        type="button"
                        className="campaign-text-button"
                        aria-label={`Change: ${heardLabel(q)}`}
                        onClick={() => reopen(q)}
                      >
                        Change
                      </button>
                    )}
                  </div>
                ))}
              </dl>
            </li>
          ) : null}
          {step === 3 && answers.channel !== 'email_text' ? (
            <Exchange
              asked="Pick a design."
              said={design ?? 'Chosen design'}
              edit={locked || thinking ? undefined : toDesigns}
            />
          ) : null}
        </ol>
        <div ref={end} className="campaign-send-now">
          {building && talk.step !== 3 ? (
            // He closed the window during the build and opened it again.
            <p role="status" className="campaign-conversation-bubble">
              Your last email is still being set up…
            </p>
          ) : thinking && step === 1 ? (
            <>
              <p role="status" className="campaign-conversation-bubble">
                {progress || 'Reading your message'}…
              </p>
              {turn ? (
                <button
                  type="button"
                  className="campaign-text-button"
                  onClick={() => {
                    // Nothing understood yet: his words start the email.
                    if (question === 'topic') return goByHand(thinking.text)
                    setProgress('')
                    setError('')
                    change(() => ({ ask: null }))
                  }}
                >
                  Choose it myself
                </button>
              ) : null}
            </>
          ) : notice ? (
            <>
              <p role="status" className="campaign-conversation-bubble">
                {notice.text}
              </p>
              {notice.choices.length ? (
                <Choices label="What to do about the date">
                  {notice.choices.map(({ label, choose }) => (
                    <Choice key={label} on={false} choose={choose}>
                      {label}
                    </Choice>
                  ))}
                </Choices>
              ) : null}
            </>
          ) : question ? (
            <>
              {inTalk ? null : (
                <p className="campaign-conversation-bubble">
                  {lostOffer
                    ? `${given.offer} can’t be used on that day. `
                    : ''}
                  {question === 'audience' && answers.who && making.busy
                    ? makingText(answers.who)
                    : questionText(question, answers)}
                </p>
              )}
              {unread && !typedOnly ? (
                <p role="alert" className="campaign-modal-error">
                  {unread.message}{' '}
                  {unread.fix ? (
                    fixLink(unread.fix.href, `${unread.fix.label} Klaviyo`)
                  ) : (
                    <button
                      type="button"
                      className="campaign-text-button"
                      onClick={readAgain}
                    >
                      Try again
                    </button>
                  )}
                </p>
              ) : !options && !typedOnly ? (
                <p role="status">Reading your products and codes…</p>
              ) : (
                ask
              )}
            </>
          ) : done ? (
            <>
              <p className="campaign-conversation-bubble">{done}</p>
              {choices?.length ? (
                <Choices label="What to change">
                  {choices.map(({ label, choose }) => (
                    <Choice key={label} on={false} choose={choose}>
                      {label}
                    </Choice>
                  ))}
                </Choices>
              ) : null}
            </>
          ) : (
            <>
              {thinking ? (
                <p role="status" className="campaign-conversation-bubble">
                  {progress || 'Reading your message'}…
                </p>
              ) : null}
              <p className="campaign-conversation-bubble">
                {step === 2
                  ? 'Pick a design.'
                  : built
                    ? 'I have everything. Here is what happens now.'
                    : answers.channel === 'email_text'
                      ? 'Here is your email. Tell me what to change, or create it.'
                      : 'Check it with me before I build it.'}
              </p>
            </>
          )}
        </div>
      </div>
      {error ? (
        <p role="alert" className="campaign-modal-error">
          {error}
        </p>
      ) : null}
      {built ? null : (
        <ChatBar
          label="Message to GROS"
          placeholder={
            opening
              ? 'Say it in your own words…'
              : question === 'message' || question === 'detail'
                ? 'Write it in your own words…'
                : step === 3 && answers.channel === 'email_text'
                  ? 'Make it shorter, warmer…'
                  : 'Tell GROS…'
          }
          maxLength={typedLimit}
          value={text}
          onChange={setText}
          onSend={() => void say()}
          canSend={!!text.trim() && !thinking && !locked && !!options}
          start={
            log.length && !thinking && !locked ? (
              <button
                type="button"
                className={chatBarButton}
                aria-label="Start over"
                title="Start over"
                onClick={() => {
                  setError('')
                  restart()
                }}
              >
                <RotateCcw size={18} aria-hidden="true" />
              </button>
            ) : null
          }
        />
      )}
    </section>
  )
  return (
    <ChatSplit
      className="campaign-send-room"
      chat={conversation}
      panelLabel={beside === 2 ? 'Designs' : 'Your email'}
      panel={
        big ? (
          <div
            key={beside}
            ref={bigTop}
            className="campaign-chat-card campaign-send-wide"
            // It waits while he answers in the chat, and then shows the change.
            inert={step === 1}
          >
            {big}
          </div>
        ) : null
      }
    />
  )
}

const heardLabels: Record<SendQuestion, string> = {
  topic: 'Email',
  products: 'Products',
  offer: 'Discount',
  message: 'It says',
  audience: 'Goes to',
  date: 'Goes out',
  detail: ''
}
const dayLabel = (date: string | null) => {
  const day = new Date(`${date}T12:00:00Z`)
  return Number.isNaN(day.getTime())
    ? ''
    : day.toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        timeZone: 'UTC'
      })
}

/** A question that is done: what GROS asked and what he answered. */
function Exchange({
  asked,
  said,
  edit
}: {
  asked: string
  said: string
  edit?: () => void
}) {
  return (
    <>
      <li className="campaign-conversation-bubble">
        <span className="sr-only">GROS: </span>
        {asked}
      </li>
      <li className="campaign-send-said">
        {edit ? (
          <button
            type="button"
            className="campaign-text-button"
            aria-label={`Change: ${asked}`}
            onClick={edit}
          >
            Change
          </button>
        ) : null}
        <span className="campaign-conversation-user">
          <span className="sr-only">You: </span>
          {said}
        </span>
      </li>
    </>
  )
}

/** The card under a question. What GROS heard is marked, never confirmed. */
function SendCard({
  question,
  answers,
  options,
  products,
  offers,
  today,
  asked,
  fixLink,
  answer,
  onMade,
  making,
  heard,
  make,
  addCode,
  say,
  skip,
  byHand
}: {
  question: SendQuestion
  answers: SendAnswers
  options: Options | null
  products: SetupProduct[]
  offers: Options['offers']
  today: string
  /** The segment he came from, when GROS can't send to it. */
  asked?: string
  fixLink: (href: string, label: string) => ReactNode
  answer: (patch: Partial<SendAnswers>, note?: string) => void
  /** A segment he just described joins the choices. */
  onMade: (segment: MadeSegment) => void
  /** The segment of the group GROS heard: running, failed or made. */
  making: SegmentMaking
  heard: boolean
  make: () => void
  /** Saves a code he has and chooses it; says why when it can't. */
  addCode: (form: FormData, way: CodeWay) => Promise<string | null>
  /** A quick answer, said to GROS as if he typed it. */
  say: (words: string) => void
  skip: () => void
  /** GROS made nothing of his words: he can choose everything himself. */
  byHand?: () => void
}) {
  const [picked, setPicked] = useState(answers.productIds)
  const [search, setSearch] = useState('')
  const makes = options?.storeCodes === 'make'
  const [adding, setAdding] = useState<CodeWay | null>(
    answers.newCode ? (makes ? 'make' : 'add') : null
  )
  const [day, setDay] = useState({ date: answers.date, time: answers.time })
  // GROS-ASK-004: any email, in his own words: never a list of kinds.
  if (question === 'topic')
    return byHand ? (
      <Choices label="Go on without GROS">
        <Choice on={false} choose={byHand}>
          Choose it myself
        </Choice>
      </Choices>
    ) : null
  if (question === 'detail')
    return (
      <Choices label="Quick answers">
        {answers.plan
          .find(({ about }) => about === 'detail')
          ?.options.map((option) => (
            <Choice key={option} on={false} choose={() => say(option)}>
              {option}
            </Choice>
          ))}
        <Choice on={false} choose={skip}>
          Skip
        </Choice>
      </Choices>
    )
  if (question === 'products') {
    const found = products.filter(({ title }) =>
      title.toLowerCase().includes(search.trim().toLowerCase())
    )
    const shown = [
      ...products.filter(({ id }) => picked.includes(id)),
      ...found.filter(({ id }) => !picked.includes(id)).slice(0, productsShown)
    ]
    return (
      <div className="campaign-chat-card campaign-send-card">
        {products.length > productsShown ? (
          <input
            type="search"
            className="campaign-input"
            aria-label="Search products"
            placeholder="Search products"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        ) : null}
        <div
          className="sequence-product-grid"
          role="group"
          aria-label="Products"
        >
          {shown.map((product) => {
            const on = picked.includes(product.id)
            return (
              <ProductTile
                key={product.id}
                product={product}
                on={on}
                disabled={!on && picked.length >= mostSetupProducts}
                choose={() =>
                  setPicked(
                    on
                      ? picked.filter((x) => x !== product.id)
                      : [...picked, product.id]
                  )
                }
              />
            )
          })}
        </div>
        {!products.length ? (
          <span>
            GROS has no product ready to show yet.{' '}
            {fixLink(needDefinitions.product.fix!.href, 'See products')}
          </span>
        ) : !found.length ? (
          <span>No matching products</span>
        ) : null}
        <Confirm
          note="Up to 3"
          disabled={!picked.length}
          press={() => answer({ productIds: picked })}
        >
          {picked.length > 1 ? 'Use these products' : 'Use this product'}
        </Confirm>
        {!answers.topic && !answers.sequence ? (
          <>
            <button
              type="button"
              className="campaign-text-button"
              onClick={() => answer(withoutProducts(answers))}
            >
              No products
            </button>
            {answers.channel === 'email_design' ? (
              <button
                type="button"
                className="campaign-text-button"
                onClick={() => answer(asText(withoutProducts(answers)))}
              >
                Send a text email, without products
              </button>
            ) : null}
          </>
        ) : null}
      </div>
    )
  }
  if (question === 'offer')
    return (
      <>
        <Choices label="Offer">
          {offers.map(({ code, percent }) => (
            <Choice
              key={code}
              on={answers.offer === code}
              choose={() => answer({ offer: code })}
            >
              {percent}% off · {code}
            </Choice>
          ))}
          <Choice
            on={answers.offer === null}
            choose={() => answer({ offer: null })}
          >
            {answers.topic || answers.sequence ? 'No code' : 'No discount'}
          </Choice>
          {options?.offersUnread ? null : (
            <>
              {makes && adding !== 'make' ? (
                <Choice on={false} choose={() => setAdding('make')}>
                  Make a new code
                </Choice>
              ) : null}
              {adding !== 'add' ? (
                <Choice on={false} choose={() => setAdding('add')}>
                  Add a code
                </Choice>
              ) : null}
            </>
          )}
        </Choices>
        {options?.offersUnread ? (
          <span role="alert">Your codes could not be read just now.</span>
        ) : adding ? (
          <AddCode
            key={adding}
            way={adding}
            start={answers.newCode}
            most={options?.maxDiscountPercent}
            today={today}
            save={(form) => addCode(form, adding)}
            cancel={() => setAdding(null)}
            connect={
              options?.storeCodes === 'connect'
                ? fixLink(
                    '/settings?section=connections',
                    'Connect Shopify and GROS makes codes for you'
                  )
                : null
            }
            limits={fixLink(
              needDefinitions.codes.fix!.href,
              'Change your max discount'
            )}
          />
        ) : null}
      </>
    )
  if (question === 'message') {
    const said = answers.message.trim()
    if (messageQuestion(answers).required && said.length < 2) return null
    return (
      <Choices label="Message">
        {said ? (
          <Choice on choose={() => answer({ message: said })}>
            Use “{said}”
          </Choice>
        ) : null}
        {messageQuestion(answers).required ? null : (
          <Choice on={false} choose={() => answer({ message: '' })}>
            Nothing special
          </Choice>
        )}
      </Choices>
    )
  }
  if (question === 'audience')
    return (
      <>
        {asked ? (
          <span role="alert">
            “{asked}” is not one of your segments here. Describe it and GROS
            makes it.
          </span>
        ) : null}
        {!asked && answers.who && !heard ? (
          <MakeHeardSegment making={making} press={make} />
        ) : null}
        <Choices label="Audience">
          {options?.audiences.map(({ id, label }) => (
            <Choice
              key={id}
              on={answers.audience === id}
              choose={() => answer({ audience: id })}
            >
              {label}
            </Choice>
          ))}
          <SegmentMaker
            label="Describe a segment"
            start={asked ?? answers.who ?? ''}
            disabled={!!making.busy}
            onMade={onMade}
            onDone={(segment) => answer({ audience: segment.id })}
          />
        </Choices>
        {options && !options.audiences.length ? (
          <span>
            No engaged audience yet.{' '}
            {fixLink('/audiences?tab=segments', 'Check your audiences')}
          </span>
        ) : null}
      </>
    )
  return (
    <div className="campaign-chat-card campaign-send-card">
      <div className="campaign-compact-date">
        <input
          type="date"
          className="campaign-input"
          aria-label="Date"
          min={today}
          value={day.date ?? ''}
          onChange={(event) => setDay({ ...day, date: event.target.value })}
        />
        <input
          type="time"
          className="campaign-input"
          aria-label={`Time · ${options?.timezone}`}
          value={day.time}
          onChange={(event) => setDay({ ...day, time: event.target.value })}
        />
      </div>
      <Confirm
        note={options?.timezone ?? ''}
        disabled={!day.date || day.date < today || !day.time}
        press={() => answer(day)}
      >
        Use this date
      </Confirm>
    </div>
  )
}

function Confirm({
  note,
  disabled,
  press,
  children
}: {
  note: string
  disabled: boolean
  press: () => void
  children: ReactNode
}) {
  return (
    <div className="campaign-send-confirm">
      <span>{note}</span>
      <button
        type="button"
        className="campaign-button"
        disabled={disabled}
        onClick={press}
      >
        {children}
      </button>
    </div>
  )
}

function Choices({ label, children }: { label: string; children: ReactNode }) {
  const id = useId()
  return (
    <div
      className="campaign-conversation-ideas"
      role="group"
      aria-labelledby={id}
    >
      <span id={id} className="sr-only">
        {label}
      </span>
      {children}
    </div>
  )
}

function Choice({
  on,
  disabled,
  choose,
  children
}: {
  on: boolean
  disabled?: boolean
  choose: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={choose}
    >
      {children}
    </button>
  )
}
