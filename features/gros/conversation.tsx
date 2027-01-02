'use client'

import { NavigationLink as Link } from '@/components/gros/navigation-link'
import type { Route } from 'next'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Copy, MessagesSquare, Plus } from 'lucide-react'
import {
  AutopilotAsk,
  AutopilotComing,
  AutopilotOpening,
  AutopilotSwitch,
  DraftPaper,
  hasPaper,
  PilotDone
} from '@/features/autopilot/screen'
import { rememberAsked, useAutopilot } from '@/features/autopilot/provider'
import { autopilotContext } from '@/features/autopilot/view'
import type { AskView } from './read-model'
import { PastChats } from './past-chats'
import { AnswerBody } from './answer-body'
import { answerPlainText, readAnswer } from './answer'
import { askAssistant } from './agent-action'
import type { TurnStatus } from './agent-contract'
import { Composer, type QueuedChatFile } from './composer'
import {
  attachmentLimit,
  attachmentMaxBytes,
  attachmentTotalBytes,
  type ChatAttachment
} from './files'
import { GrosButton } from './gros-button'
import { besideItem } from './beside'
import { BesidePanel } from './beside-panel'
import { InlineCampaignWork } from '@/features/campaign-workspace/inline-work'
import { CampaignReplyContext } from '@/features/campaign-workspace/reply-context'
import { questionLimit } from './message-context'
import { ChatSplit } from '@/components/ui/chat-split'
import { newestPlans } from '@/features/campaign-workspace/plan-approval'

type Ready = Extract<AskView, { kind: 'ready' }>
/** One tap sends these, as if he typed them. */
const starters = [
  'What should I send next?',
  'Plan my next month',
  'How did my last emails do?'
]

function CopyAnswer({ body }: { body: string }) {
  const [state, setState] = useState<'ready' | 'copied' | 'failed'>('ready')
  return (
    <button
      type="button"
      aria-label={state === 'copied' ? 'Answer copied' : 'Copy answer'}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(answerPlainText(body))
          setState('copied')
        } catch {
          setState('failed')
        }
      }}
      className="mt-3 inline-flex items-center gap-1.5 rounded px-1 py-1 text-xs text-[var(--stone)] hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-[var(--forest)]"
    >
      {state === 'copied' ? (
        <Check size={14} aria-hidden />
      ) : (
        <Copy size={14} aria-hidden />
      )}
      {state === 'copied'
        ? 'Copied'
        : state === 'failed'
          ? 'Copy unavailable'
          : null}
    </button>
  )
}

export function Conversation({
  view,
  assistant,
  proposals,
  home = false,
  draft,
  embedded,
  intro,
  panel,
  panelLabel = 'Your work',
  hold = false
}: {
  view: Ready
  assistant: string
  proposals: ReactNode
  home?: boolean
  draft?: string
  /** Retain the same durable chat and uploads inside the Campaigns dialog. */
  embedded?: {
    base: string
    title: string
    context?: string
    compact?: boolean
    revision?: boolean
    introStartsConversation?: boolean
  }
  intro?: ReactNode
  /**
   * CAMP-MONTH-001: something big to work on, on the left, with this chat as a
   * phone-width column on the right. Null: only the chat. `working`: GROS is
   * answering. The parent gives the height; the messages scroll inside.
   */
  panel?: (working: boolean) => ReactNode
  panelLabel?: string
  /** Something in the panel is being saved: he can send right after. */
  hold?: boolean
}) {
  const inRoom = panel !== undefined
  const basePath = home ? '/home' : '/gros'
  // ASK-CHAT-001: only Home and Ask GROS are inside an Autopilot.
  const autopilot = useAutopilot()
  const router = useRouter()
  const [historyOpen, setHistoryOpen] = useState(false)
  const [question, setQuestion] = useState(draft ?? '')
  const [files, setFiles] = useState<QueuedChatFile[]>([])
  const removedFiles = useRef(new Set<string>())
  const [sending, setWorking] = useState(false)
  const submitting = useRef(false)
  const latestAnswer = view.open?.messages.findLast((m) => m.fromGros)
  const [turnId, setTurnId] = useState<string | null>(
    latestAnswer?.turn ?? null
  )
  const [turnState, setTurnState] = useState<TurnStatus | null>(null)
  const working =
    sending ||
    !!(turnState && ['queued', 'running'].includes(turnState.status)) ||
    (!turnState &&
      !!turnId &&
      latestAnswer?.turn === turnId &&
      latestAnswer.body === 'Reading your question…')
  const focusComposer = () => {
    document.getElementById('gros-message')?.focus()
    document
      .getElementById('gros-message')
      ?.scrollIntoView?.({ block: 'center', behavior: 'instant' })
  }
  /** A suggestion goes after what he already wrote. */
  function addWords(text: string) {
    setQuestion((typed) => (typed.trim() ? `${typed.trim()}\n\n${text}` : text))
    focusComposer()
  }
  const [error, setError] = useState('')
  const [optimistic, setOptimistic] = useState<{
    /** The newest saved message when he asked. */
    last?: string
    question: string
    baseCount: number
    body?: string
    files?: ChatAttachment[]
  } | null>(null)
  const request = useRef<{
    text: string
    context?: string
    fileKey: string
    id: string
  } | null>(null)
  const bottom = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  const chat = view.open
  const hasMessages = !!chat?.messages.length || !!chat?.paged || !!optimistic
  const introIsStarting = Boolean(intro && embedded?.introStartsConversation)
  const pendingMessage =
    optimistic && (chat?.messages.length ?? 0) <= optimistic.baseCount
  const lastReplyBody = pendingMessage
    ? optimistic.body
    : latestAnswer?.turn === turnId && turnState?.body
      ? turnState.body
      : latestAnswer?.body
  const answers = (chat?.messages ?? []).flatMap((m) =>
    m.fromGros
      ? [
          {
            id: m.id,
            body: m.turn === turnId && turnState?.body ? turnState.body : m.body
          }
        ]
      : []
  )
  const approvable = newestPlans(answers)
  // CHAT-ROOM-001: an email, a plan or saved work opens left of Ask GROS, the
  // newest one by itself. Autopilot (`intro`) and the windows bring their own.
  const roomy = !embedded && !panel
  const big = roomy
    ? answers.flatMap((a) => besideItem(a.id, a.body) ?? [])
    : []
  const newestBig = big.at(-1)?.message ?? null
  const [picked, setPicked] = useState<{
    newest: string | null
    message: string | null
  } | null>(null)
  const shownBig =
    picked?.newest === newestBig ? (picked?.message ?? null) : newestBig
  const shown = big.find((b) => b.message === shownBig)
  /** The messages scroll inside and the text bar is always in view. */
  const filled = inRoom || !embedded
  // The newest chat is where the work goes on: GROS asks his next question
  // there and in a new chat, never under an old one.
  const ahead =
    !!autopilot &&
    !embedded &&
    !chat?.paged &&
    !view.missing &&
    (!chat || chat.id === view.chats[0]?.id)
  /** GROS's question stands here, and nothing else covers its email. */
  const facing = ahead && !shown
  const paper = ahead && !shown && hasPaper(autopilot) ? autopilot : null
  /** Something stands left of the chat. */
  const beside = !!shown || !!paper
  const lastReply = lastReplyBody ? readAnswer(lastReplyBody) : null
  const suggestions =
    !working && !chat?.paged && lastReply?.campaignUi?.type !== 'choices'
      ? Array.from(
          new Set(
            lastReply?.followUps?.map((text) => text.trim()).filter(Boolean)
          )
        )
      : []
  async function upload(file: QueuedChatFile) {
    setFiles((prior) =>
      prior.map((f) =>
        f.local === file.local ? { ...f, uploading: true, error: undefined } : f
      )
    )
    try {
      const form = new FormData()
      form.set('file', file.file)
      const r = await fetch('/api/v1/gros/files', {
        method: 'POST',
        body: form
      })
      const data = (await r.json()) as ChatAttachment & { error?: string }
      if (!r.ok || data.error)
        throw new Error(data.error ?? 'The file could not be uploaded.')
      if (removedFiles.current.has(file.local)) {
        void fetch(`/api/v1/gros/files/${data.id}`, { method: 'DELETE' })
        return
      }
      if (!active.current) return
      setFiles((prior) =>
        prior.map((f) =>
          f.local === file.local ? { ...f, ...data, uploading: false } : f
        )
      )
    } catch (error) {
      if (active.current) {
        const message =
          error instanceof Error
            ? error.message
            : 'The file could not be uploaded.'
        setFiles((prior) =>
          prior.map((f) =>
            f.local === file.local
              ? { ...f, uploading: false, error: message }
              : f
          )
        )
        setError(message)
      }
    }
  }
  function addFiles(picked: File[]) {
    if (working) return
    if (files.length + picked.length > attachmentLimit) {
      setError('Attach up to five files per message.')
      return
    }
    if (
      files.reduce((n, f) => n + f.bytes, 0) +
        picked.reduce((n, f) => n + f.size, 0) >
      attachmentTotalBytes
    ) {
      setError('Use at most 6 MB of attachments per message.')
      return
    }
    if (picked.some((f) => f.size > attachmentMaxBytes || !f.size)) {
      setError('Choose files up to 3 MB each.')
      return
    }
    const added = picked.map((file) => ({
      local: crypto.randomUUID(),
      name: file.name,
      bytes: file.size,
      mediaType: file.type,
      uploading: true,
      file
    }))
    setFiles((prior) => [...prior, ...added])
    setError('')
    for (const file of added) void upload(file)
  }
  function removeFile(local: string) {
    removedFiles.current.add(local)
    setError('')
    const file = files.find((f) => f.local === local)
    setFiles((prior) => prior.filter((f) => f.local !== local))
    if (file?.id)
      void fetch(`/api/v1/gros/files/${file.id}`, { method: 'DELETE' })
  }
  useEffect(() => {
    if (!turnId) return
    let disposed = false
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const response = await fetch(`/api/v1/gros/turns/${turnId}`, {
          cache: 'no-store'
        })
        if (!response.ok) throw new Error('reply_unavailable')
        const state = (await response.json()) as TurnStatus
        if (disposed) return
        setTurnState(state)
        setError('')
        if (state.status === 'succeeded' || state.status === 'failed') {
          setOptimistic((prior) =>
            prior ? { ...prior, body: state.body ?? undefined } : null
          )
          router.refresh()
          return
        }
        if (state.canResume)
          await fetch(`/api/v1/gros/turns/${turnId}`, { method: 'POST' })
      } catch {
        if (!disposed)
          setError(
            'The connection was interrupted. Your question is saved; reconnecting…'
          )
      }
      if (!disposed) timer = setTimeout(poll, 2000)
    }
    void poll()
    return () => {
      disposed = true
      clearTimeout(timer)
    }
  }, [turnId, router])
  const newest = `${chat?.messages.length ?? 0}:${latestAnswer?.body.length ?? 0}:${optimistic ? 1 : 0}:${turnState?.body?.length ?? 0}`
  // His next question, and what he did, are never below the edge.
  const asked =
    ahead && autopilot
      ? [
          autopilot.view.draft?.id,
          autopilot.view.state,
          !!autopilot.letter.letter,
          autopilot.note,
          autopilot.error,
          ...Object.values(autopilot.runs).map((r) => r.state)
        ].join(':')
      : ''
  const reads = !hasMessages && !autopilot?.view.draft
  useEffect(() => {
    const el = scroller.current
    if (filled && el && !chat?.paged && !reads) el.scrollTop = el.scrollHeight
  }, [filled, newest, asked, reads, chat?.paged])
  useEffect(() => {
    if (optimistic && !filled)
      bottom.current?.scrollIntoView?.({ block: 'end', behavior: 'instant' })
  }, [optimistic, filled])

  async function send(override?: string, choices?: string) {
    if (
      submitting.current ||
      chat?.paged ||
      working ||
      hold ||
      files.some((f) => f.uploading || f.error) ||
      (!(override ?? question).trim() && !files.length)
    )
      return
    const text = (override ?? question).trim() || 'Analyze the attached files.'
    const around =
      autopilot && !embedded
        ? autopilotContext(autopilot.view, facing)
        : undefined
    const context = [choices, embedded?.context, around]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, questionLimit)
    const attached = files.flatMap((f) =>
      f.id
        ? [{ id: f.id, name: f.name, bytes: f.bytes, mediaType: f.mediaType }]
        : []
    )
    const fileKey = attached
      .map((f) => f.id)
      .sort()
      .join(',')
    if (
      !request.current ||
      request.current.text !== text ||
      request.current.context !== context ||
      request.current.fileKey !== fileKey
    )
      request.current = { text, context, fileKey, id: crypto.randomUUID() }
    submitting.current = true
    // A suggestion leaves the words he is still writing.
    const typed = override === undefined
    if (typed) setQuestion('')
    setWorking(true)
    setHistoryOpen(false)
    setError('')
    setOptimistic({
      question: text,
      baseCount: chat?.messages.length ?? 0,
      last: chat?.messages.at(-1)?.id,
      files: attached
    })
    try {
      const result = await askAssistant({
        chat: chat?.id ?? null,
        question: text,
        ...(context ? { context } : {}),
        campaign: null,
        attachments: attached.map((f) => f.id),
        request: request.current.id
      })
      if (!active.current) return
      if ('error' in result) {
        setQuestion((kept) => kept || text)
        setError(result.error)
        setOptimistic(null)
      } else {
        if (around)
          rememberAsked(result.turn, {
            facing,
            draft: (facing && autopilot?.view.draft?.id) || null,
            version: (facing && autopilot?.view.draft?.version) || null
          })
        setFiles([])
        setOptimistic({
          question: text,
          baseCount: chat?.messages.length ?? 0,
          last: chat?.messages.at(-1)?.id,
          body: undefined,
          files: attached
        })
        setTurnState({
          id: result.turn,
          chat: result.chat,
          status: 'queued',
          progress: 'Reading your question',
          body: null,
          canResume: false
        })
        request.current = null
        if (chat?.id === result.chat) {
          setTurnId(result.turn)
          router.refresh()
        } else {
          // The new chat mounts its own poller. Refreshing this old address
          // or polling before navigation can race and discard the new view.
          router.replace(conversationHref(result.chat), { scroll: false })
        }
      }
    } catch {
      setQuestion((kept) => kept || text)
      setError('Your message could not be sent. Try again.')
      setOptimistic(null)
    } finally {
      submitting.current = false
      setWorking(false)
    }
  }

  function replyFromAnswer(text: string) {
    // A new chat opens on a new page, where his unsent words would be gone.
    if (!chat && question.trim()) addWords(text)
    else void send(text)
  }

  function besideFor(message: string) {
    const item = big.find((b) => b.message === message)
    return item
      ? {
          item,
          shown: item === shown,
          onOpen: () => setPicked({ newest: newestBig, message })
        }
      : undefined
  }

  /** What GROS did with his message, under the reply to it. */
  function done(turn: string | undefined, body: string, said = '') {
    const order = autopilot && turn ? readAnswer(body)?.pilot : undefined
    return order ? (
      <PilotDone order={order} turn={turn!} said={said} facing={facing} />
    ) : null
  }

  function conversationHref(chatId: string, before?: number) {
    const base = embedded ? `${embedded.base}&` : `${basePath}?`
    return `${base}chat=${chatId}${before === undefined ? '' : `&before=${before}`}` as Route
  }

  const room = (
    <div
      className={`gros-chat relative flex overflow-clip bg-white text-[var(--ink)] ${inRoom ? 'gros-chat-room' : 'rounded-[20px]'} ${inRoom ? '' : embedded?.compact ? 'campaign-conversation' : introIsStarting && !hasMessages ? '' : embedded ? 'min-h-[520px]' : 'h-full min-h-[420px]'}`}
    >
      {embedded ? null : (
        <PastChats
          chats={view.chats}
          open={chat?.id}
          base={basePath}
          shown={historyOpen}
          narrow={beside}
          autopilot={!!autopilot}
          onClose={() => setHistoryOpen(false)}
        />
      )}
      <section
        aria-label={chat?.title ?? 'New conversation'}
        className={`flex min-w-0 flex-1 flex-col ${filled ? 'min-h-0' : ''}`}
      >
        {!embedded ? (
          <div className="flex min-h-16 items-center justify-between gap-3 px-5 py-3 sm:px-7">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                aria-expanded={historyOpen}
                onClick={() => setHistoryOpen(!historyOpen)}
                className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium hover:bg-[var(--mist)] focus-visible:outline-2 focus-visible:outline-[var(--forest)] ${beside ? '' : 'xl:hidden'}`}
              >
                <MessagesSquare size={17} aria-hidden />
                Past chats
              </button>
              {chat && !beside ? (
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-medium">{chat.title}</h2>
                </div>
              ) : null}
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-x-4 gap-y-1">
              {beside ? null : <AutopilotSwitch />}
              {chat?.mine && !beside ? (
                <GrosButton
                  label={chat.shared ? 'Make private' : 'Share chat'}
                  kind="quiet"
                  fields={{
                    kind: 'visibility',
                    chat: chat.id,
                    visibility: chat.shared ? 'private' : 'shared'
                  }}
                  confirm={
                    chat.shared
                      ? undefined
                      : 'Everyone in your workspace will see this whole chat. Share it?'
                  }
                />
              ) : null}
              <Link
                href={basePath}
                aria-disabled={working || undefined}
                onClick={(event) => {
                  if (working) {
                    event.preventDefault()
                    return
                  }
                  setQuestion('')
                  for (const file of files) removeFile(file.local)
                  setError('')
                  setOptimistic(null)
                  request.current = null
                  setHistoryOpen(false)
                }}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm font-medium hover:bg-[var(--mist)]"
              >
                <Plus size={15} aria-hidden />
                New chat
              </Link>
            </div>
          </div>
        ) : null}
        {beside && !embedded && autopilot ? (
          <div className="px-5 pb-3">
            <AutopilotSwitch />
          </div>
        ) : null}
        {intro ? (
          <div
            hidden={introIsStarting && hasMessages}
            className={
              introIsStarting
                ? inRoom
                  ? 'min-h-0 w-full flex-1 overflow-y-auto'
                  : 'w-full'
                : 'mx-auto w-full max-w-[840px] px-6 py-5 sm:px-10'
            }
          >
            <CampaignReplyContext.Provider
              value={(text, choices) => {
                void send(text, choices)
              }}
            >
              {intro}
            </CampaignReplyContext.Provider>
          </div>
        ) : null}
        {view.missing ? (
          <div role="alert" className="m-8">
            <h2 className="text-lg font-semibold">Chat not available</h2>
            <p className="mt-2 text-sm text-[var(--stone)]">
              It is private to the person who started it, or it belongs to
              another workspace.
            </p>
            <Link
              href={basePath}
              className="mt-4 inline-block text-sm underline"
            >
              Show your chats
            </Link>
          </div>
        ) : (
          <>
            {!hasMessages && introIsStarting ? null : !hasMessages &&
              !autopilot ? (
              <div
                className={
                  embedded?.compact
                    ? 'campaign-conversation-opening'
                    : `mx-auto flex w-full max-w-[840px] flex-1 flex-col px-6 sm:px-10 ${filled ? 'min-h-0 [justify-content:safe_center] overflow-y-auto pt-10 pb-12' : 'justify-center pt-10 pb-12'}`
                }
              >
                {embedded?.compact ? (
                  <>
                    <p className="campaign-conversation-bubble">
                      {embedded.revision
                        ? 'What would you like to change in this campaign?'
                        : 'What do you want to send? I’ll suggest who gets it, when, and a design to use.'}
                    </p>
                    <div
                      className="campaign-conversation-ideas"
                      aria-label="Message ideas"
                    >
                      {(embedded.revision
                        ? [
                            'Shorten the copy',
                            'Change the angle',
                            'Make it more conversational'
                          ]
                        : [
                            'Gift cards',
                            'A sale',
                            'New product',
                            'Back in stock',
                            'Holiday message'
                          ]
                      ).map((idea) => (
                        <button
                          type="button"
                          key={idea}
                          onClick={() => {
                            setQuestion(idea)
                            focusComposer()
                          }}
                        >
                          {idea}
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <>
                    <h2 className="mb-7 max-w-[640px] text-[clamp(28px,3vw,40px)] leading-[1.2] font-medium tracking-[-0.025em]">
                      {embedded ? embedded.title : 'What should we work on?'}
                    </h2>
                  </>
                )}
                <Composer
                  compact={embedded?.compact}
                  revision={embedded?.revision}
                  question={question}
                  onQuestion={setQuestion}
                  onSend={send}
                  working={working}
                  files={files}
                  onFiles={addFiles}
                  onRemove={removeFile}
                  onRetry={(local) => {
                    const file = files.find((f) => f.local === local)
                    if (file) void upload(file)
                  }}
                />
                {embedded ? null : (
                  <Suggestions
                    label="Things you can ask"
                    items={starters}
                    disabled={working}
                    onChoose={replyFromAnswer}
                  />
                )}
              </div>
            ) : (
              <>
                <div
                  ref={scroller}
                  className={
                    filled ? 'min-h-0 flex-1 overflow-y-auto' : 'contents'
                  }
                >
                  <div
                    className={
                      embedded?.compact
                        ? 'campaign-conversation-history'
                        : `mx-auto w-full max-w-[840px] flex-1 pt-4 pb-6 ${beside ? 'px-5' : 'px-6 sm:px-10'}`
                    }
                  >
                    {chat?.earlier !== null && chat?.earlier !== undefined ? (
                      <Link
                        href={conversationHref(chat.id, chat.earlier)}
                        className="mb-6 block text-center text-xs text-[var(--stone)] underline"
                      >
                        Show earlier messages
                      </Link>
                    ) : null}
                    <ol
                      aria-label="Messages"
                      className={
                        embedded?.compact
                          ? 'campaign-conversation-messages'
                          : 'space-y-8'
                      }
                    >
                      {ahead && !hasMessages ? (
                        <AutopilotOpening list={beside} />
                      ) : null}
                      {chat?.messages.map((m, i) => (
                        <li
                          key={m.id}
                          className={
                            m.fromGros
                              ? embedded?.compact
                                ? 'campaign-conversation-bubble campaign-conversation-answer'
                                : 'min-w-0'
                              : embedded?.compact
                                ? 'campaign-conversation-user'
                                : 'ml-auto max-w-[85%] rounded-[18px] bg-[var(--forest)] px-5 py-3 text-white'
                          }
                        >
                          {m.fromGros ? (
                            <>
                              <p
                                className={
                                  embedded?.compact
                                    ? 'sr-only'
                                    : 'mb-2 text-xs font-semibold text-[var(--forest)]'
                                }
                              >
                                {assistant}
                              </p>
                              {m.turn === turnId &&
                              turnState &&
                              ['queued', 'running'].includes(
                                turnState.status
                              ) ? (
                                <p
                                  role="status"
                                  className="py-3 text-sm text-[var(--stone)]"
                                >
                                  {turnState.progress}…
                                </p>
                              ) : (
                                <>
                                  <AnswerBody
                                    beside={besideFor(m.id)}
                                    canApprove={
                                      !chat.paged && approvable.has(m.id)
                                    }
                                    renderArtifact={
                                      embedded
                                        ? (id) => <InlineCampaignWork id={id} />
                                        : undefined
                                    }
                                    owner={view.owner}
                                    ruleAnswers={chat?.ruleAnswers}
                                    chat={chat?.id}
                                    onReply={replyFromAnswer}
                                    replyDisabled={working || !!chat?.paged}
                                    body={
                                      m.turn === turnId && turnState?.body
                                        ? turnState.body
                                        : m.body
                                    }
                                  />
                                  <CopyAnswer
                                    body={
                                      m.turn === turnId && turnState?.body
                                        ? turnState.body
                                        : m.body
                                    }
                                  />
                                  {done(
                                    m.turn,
                                    m.turn === turnId && turnState?.body
                                      ? turnState.body
                                      : m.body,
                                    chat.messages[i - 1]?.body
                                  )}
                                </>
                              )}
                            </>
                          ) : (
                            <>
                              <span className="sr-only">
                                {m.byYou ? 'You' : 'A teammate'}
                              </span>
                              <p className="text-[15px] leading-7 break-words whitespace-pre-wrap">
                                {m.body}
                              </p>
                              <MessageFiles files={m.files} />
                            </>
                          )}
                        </li>
                      ))}
                      {optimistic &&
                      (chat?.messages.length ?? 0) <= optimistic.baseCount ? (
                        <>
                          <li
                            className={
                              embedded?.compact
                                ? 'campaign-conversation-user'
                                : 'ml-auto max-w-[85%] rounded-[18px] bg-[var(--forest)] px-5 py-3 text-white'
                            }
                          >
                            <p className="text-[15px] leading-7 break-words whitespace-pre-wrap">
                              {optimistic.question}
                            </p>
                            <MessageFiles files={optimistic.files} />
                          </li>
                          <li
                            className={
                              embedded?.compact
                                ? 'campaign-conversation-bubble campaign-conversation-answer'
                                : 'min-w-0'
                            }
                          >
                            <p
                              className={
                                embedded?.compact
                                  ? 'sr-only'
                                  : 'mb-2 text-xs font-semibold text-[var(--forest)]'
                              }
                            >
                              {assistant}
                            </p>
                            {optimistic.body ? (
                              <>
                                <AnswerBody
                                  canApprove
                                  renderArtifact={
                                    embedded
                                      ? (id) => <InlineCampaignWork id={id} />
                                      : undefined
                                  }
                                  body={optimistic.body}
                                  owner={view.owner}
                                  chat={chat?.id}
                                  onReply={replyFromAnswer}
                                  replyDisabled={working}
                                />
                                <CopyAnswer body={optimistic.body} />
                                {done(
                                  turnId ?? undefined,
                                  optimistic.body,
                                  optimistic.question
                                )}
                              </>
                            ) : (
                              <p
                                role="status"
                                className="py-3 text-sm text-[var(--stone)]"
                              >
                                {turnState?.progress ?? 'Reading your question'}
                                …
                              </p>
                            )}
                          </li>
                        </>
                      ) : null}
                      {ahead && !working ? <AutopilotAsk /> : null}
                    </ol>
                    {chat?.paged ? (
                      <Link
                        href={conversationHref(chat.id)}
                        className="mt-5 block text-xs underline"
                      >
                        Show latest messages
                      </Link>
                    ) : null}
                    {proposals}
                    {suggestions.length ? (
                      <Suggestions
                        label="Suggested follow-up messages"
                        items={suggestions}
                        onChoose={replyFromAnswer}
                      />
                    ) : null}
                  </div>
                </div>
                <div
                  hidden={chat?.paged}
                  className={
                    embedded?.compact
                      ? 'campaign-conversation-input campaign-modal-footer'
                      : `bg-white pt-3 pb-5 ${beside ? 'px-4' : 'px-6 sm:px-10'} ${filled ? 'shrink-0' : 'sticky bottom-0 z-10'}`
                  }
                >
                  <div className="mx-auto w-full max-w-[760px]">
                    <Composer
                      compact={embedded?.compact}
                      revision={embedded?.revision}
                      question={question}
                      onQuestion={setQuestion}
                      onSend={send}
                      working={working}
                      files={files}
                      onFiles={addFiles}
                      onRemove={removeFile}
                      onRetry={(local) => {
                        const file = files.find((f) => f.local === local)
                        if (file) void upload(file)
                      }}
                    />
                  </div>
                </div>
              </>
            )}
            {error ? (
              <p
                role="alert"
                className="mx-auto mb-5 w-full max-w-[760px] px-6 text-sm text-red-700"
              >
                {error}
              </p>
            ) : null}
          </>
        )}
        <div ref={bottom} />
      </section>
    </div>
  )
  if (roomy) {
    const tall = home
      ? 'h-[clamp(520px,calc(100dvh-170px),860px)]'
      : 'h-[calc(100dvh-155px)] min-h-[420px]'
    // What goes out next stands beside the chat, not in it.
    const coming = !beside && autopilot?.view.upcoming.length ? autopilot : null
    return (
      <div
        className={`grid gap-[var(--space-5)] ${coming ? 'xl:grid-cols-[minmax(0,1fr)_320px]' : ''}`}
      >
        <div className={`min-w-0 ${tall}`}>
          <ChatSplit
            wide
            chat={room}
            panelLabel={paper ? 'The email' : 'Your work'}
            panel={
              paper ? (
                <DraftPaper pilot={paper} />
              ) : shown ? (
                <BesidePanel
                  item={shown}
                  chat={
                    view.owner && !chat?.paged && approvable.has(shown.message)
                      ? chat?.id
                      : undefined
                  }
                  working={working || !!chat?.paged}
                  onReply={replyFromAnswer}
                  onClose={() =>
                    setPicked({ newest: newestBig, message: null })
                  }
                />
              ) : null
            }
          />
        </div>
        {coming ? <AutopilotComing className={tall} /> : null}
      </div>
    )
  }
  if (!panel) return room
  const arriving = !!optimistic && chat?.messages.at(-1)?.id === optimistic.last
  return (
    <ChatSplit
      className={
        introIsStarting && !hasMessages ? 'gros-chat-starting' : undefined
      }
      chat={room}
      // Until the finished answer is in the saved chat, its plan is not here.
      panel={panel(working || arriving)}
      panelLabel={panelLabel}
    />
  )
}

/** Short sentences he can send with one tap. */
function Suggestions({
  label,
  items,
  disabled = false,
  onChoose
}: {
  label: string
  items: readonly string[]
  disabled?: boolean
  onChoose: (text: string) => void
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="mt-5 flex flex-wrap gap-x-5 gap-y-2"
    >
      {items.map((text) => (
        <button
          key={text}
          type="button"
          disabled={disabled}
          className="text-left text-sm font-medium text-[var(--forest)] underline underline-offset-4 hover:no-underline focus-visible:outline-2 focus-visible:outline-[var(--forest)]"
          onClick={() => onChoose(text)}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

function MessageFiles({ files }: { files?: readonly ChatAttachment[] }) {
  if (!files?.length) return null
  return (
    <ul aria-label="Message attachments" className="mt-3 flex flex-wrap gap-2">
      {files.map((file) => (
        <li key={file.id}>
          <a
            href={`/api/v1/gros/files/${file.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block max-w-full rounded-lg border border-white/60 px-3 py-2 text-sm font-medium break-all underline underline-offset-2"
          >
            {file.name}
          </a>
        </li>
      ))}
    </ul>
  )
}
