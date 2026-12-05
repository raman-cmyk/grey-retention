'use client'

import { NavigationLink as Link } from '@/components/gros/navigation-link'
import type { Route } from 'next'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowUpRight,
  ChartNoAxesCombined,
  Check,
  Copy,
  History,
  Mail,
  MessageCircle,
  Plus,
  Route as RouteIcon,
  Users,
  Search,
  FileText,
  X
} from 'lucide-react'
import type { AskView } from './read-model'
import { AnswerBody } from './answer-body'
import { answerPlainText, readAnswer } from './answer'
import { askAssistant } from './agent-action'
import type { TurnStatus } from './agent-contract'
import { Composer } from './composer'
import { GrosButton } from './gros-button'

type Ready = Extract<AskView, { kind: 'ready' }>
const starters = [
  {
    title: 'Find opportunities',
    detail: 'Investigate what could improve retention.',
    prompt:
      'Analyze my account and identify the three strongest retention opportunities. Show your evidence and what we should do first.',
    icon: Mail
  },
  {
    title: 'Understand results',
    detail: 'Ask a question and explore the numbers.',
    prompt:
      'Compare revenue and repeat purchases for the last two complete months. Explain how you calculated them.',
    icon: ChartNoAxesCombined
  },
  {
    title: 'Plan my campaigns',
    detail: 'Turn brand context into the next 15 days.',
    prompt:
      'Draft a 15-day campaign plan for my brand using our products, approved offers and past performance.',
    icon: RouteIcon
  },
  {
    title: 'Write an email',
    detail: 'Create a draft, then refine it together.',
    prompt:
      'Help me write an email for my brand. Look at our products and brand context, then propose a useful angle and draft the email.',
    icon: FileText
  },
  {
    title: 'Explore my audience',
    detail: 'Understand customers and buying patterns.',
    prompt:
      'Which customer groups should we focus on for repeat purchases? Analyze the account and propose clear segment rules.',
    icon: Users
  },
  {
    title: 'Audit my flows',
    detail: 'Find gaps and prioritize the next fixes.',
    prompt:
      'Review my active Klaviyo flows. Identify gaps and what we should investigate or improve first.',
    icon: Search
  }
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
          : 'Copy'}
    </button>
  )
}

export function Conversation({
  view,
  assistant,
  proposals
}: {
  view: Ready
  assistant: string
  proposals: ReactNode
}) {
  const router = useRouter()
  const [historyOpen, setHistoryOpen] = useState(false)
  const [question, setQuestion] = useState('')
  const [campaign, setCampaign] = useState('')
  const [sending, setWorking] = useState(false)
  const [turnId, setTurnId] = useState<string | null>(
    view.open?.messages.findLast((m) => m.fromGros)?.turn ?? null
  )
  const [turnState, setTurnState] = useState<TurnStatus | null>(null)
  const working =
    sending || !!(turnState && ['queued', 'running'].includes(turnState.status))
  const [error, setError] = useState('')
  const [optimistic, setOptimistic] = useState<{
    question: string
    baseCount: number
    body?: string
  } | null>(null)
  const request = useRef<{ text: string; campaign: string; id: string } | null>(
    null
  )
  const bottom = useRef<HTMLDivElement>(null)
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  const chat = view.open
  const hasMessages = !!chat?.messages.length || !!chat?.paged || !!optimistic
  const latest = chat?.messages.findLast((m) => m.fromGros)
  const followUps = latest ? readAnswer(latest.body)?.followUps : undefined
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
  useEffect(() => {
    if (optimistic)
      bottom.current?.scrollIntoView?.({ block: 'end', behavior: 'instant' })
  }, [optimistic])

  async function send() {
    if (working || !question.trim()) return
    const text = question.trim()
    if (
      !request.current ||
      request.current.text !== text ||
      request.current.campaign !== campaign
    )
      request.current = { text, campaign, id: crypto.randomUUID() }
    setQuestion('')
    setWorking(true)
    setHistoryOpen(false)
    setError('')
    setOptimistic({ question: text, baseCount: chat?.messages.length ?? 0 })
    try {
      const result = await askAssistant({
        chat: chat?.id ?? null,
        question: text,
        campaign: campaign || null,
        request: request.current.id
      })
      if (!active.current) return
      if ('error' in result) {
        setQuestion(text)
        setError(result.error)
        setOptimistic(null)
      } else {
        setQuestion('')
        setOptimistic({
          question: text,
          baseCount: chat?.messages.length ?? 0,
          body: undefined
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
          router.replace(`/gros?chat=${result.chat}` as Route, {
            scroll: false
          })
        }
      }
    } catch {
      setQuestion(text)
      setError('Your message could not be sent. Try again.')
      setOptimistic(null)
    } finally {
      setWorking(false)
    }
  }

  return (
    <div className="relative flex min-h-[calc(100dvh-155px)] overflow-clip rounded-[28px] bg-white">
      {historyOpen ? (
        <aside
          aria-label="Chats"
          className="absolute inset-y-0 left-0 z-30 max-h-[calc(100dvh-180px)] w-[min(280px,100%)] overflow-y-auto border-r border-[var(--line)] bg-[#fafbf7] px-4 py-5"
        >
          <div className="mb-5 flex items-center justify-between">
            <h2 className="text-sm font-semibold">Recent chats</h2>
            <button
              type="button"
              aria-label="Close history"
              onClick={() => setHistoryOpen(false)}
              className="rounded-lg p-1.5 hover:bg-[var(--mist)]"
            >
              <X size={16} />
            </button>
          </div>
          <nav aria-label="Conversations">
            <ul className="space-y-1">
              {view.chats.map((c) => (
                <li key={c.id}>
                  <Link
                    href={`/gros?chat=${c.id}` as Route}
                    aria-current={chat?.id === c.id ? 'page' : undefined}
                    className={`block rounded-xl px-3 py-3 hover:bg-[var(--mist)] ${chat?.id === c.id ? 'bg-[var(--lime-soft)]' : ''}`}
                  >
                    <span className="block truncate text-sm font-medium">
                      {c.title}
                    </span>
                    <span className="mt-1 block text-[11px] text-[var(--stone)]">
                      {c.shared ? 'Shared' : 'Private'} ·{' '}
                      {c.mine ? 'Started by you' : 'Started by a teammate'}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          {!view.chats.length ? (
            <p className="text-xs leading-5 text-[var(--stone)]">
              Your conversations will appear here after your first message.
            </p>
          ) : null}
        </aside>
      ) : null}
      <section
        aria-label={chat?.title ?? 'New conversation'}
        className="flex min-w-0 flex-1 flex-col"
      >
        <div className="flex min-h-16 items-center justify-between gap-3 px-5 py-3 sm:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label="Chat history"
              aria-expanded={historyOpen}
              onClick={() => setHistoryOpen(!historyOpen)}
              className="rounded-lg p-2 text-[var(--stone)] hover:bg-[var(--mist)] focus-visible:outline-2 focus-visible:outline-[var(--forest)]"
            >
              <History size={19} />
            </button>
            {chat ? (
              <div className="min-w-0">
                <h2 className="truncate text-sm font-medium">{chat.title}</h2>
                <span className="text-[11px] text-[var(--stone)]">
                  {chat.shared ? 'Shared' : 'Private'} ·{' '}
                  {chat.mine ? 'Started by you' : 'Started by a teammate'}
                </span>
              </div>
            ) : (
              <span className="text-sm text-[var(--stone)]">
                Your growth workspace
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {chat?.mine ? (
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
              href="/gros"
              aria-disabled={working || undefined}
              onClick={(event) => {
                if (working) {
                  event.preventDefault()
                  return
                }
                setQuestion('')
                setCampaign('')
                setError('')
                setOptimistic(null)
                request.current = null
                setHistoryOpen(false)
              }}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium hover:bg-[var(--mist)]"
            >
              <Plus size={15} aria-hidden />
              New chat
            </Link>
          </div>
        </div>
        {view.missing ? (
          <div role="alert" className="m-8">
            <h2 className="text-lg font-semibold">Chat not available</h2>
            <p className="mt-2 text-sm text-[var(--stone)]">
              It is private to the person who started it, or it belongs to
              another workspace.
            </p>
            <Link href="/gros" className="mt-4 inline-block text-sm underline">
              Show your chats
            </Link>
          </div>
        ) : (
          <>
            {!hasMessages ? (
              <div className="mx-auto flex w-full max-w-[840px] flex-1 flex-col justify-center px-6 pt-10 pb-12 sm:px-10">
                <div className="mb-7 flex size-12 items-center justify-center rounded-2xl bg-[var(--lime-soft)] text-[var(--forest)]">
                  <MessageCircle size={24} strokeWidth={1.6} aria-hidden />
                </div>
                <h2 className="max-w-[640px] text-[clamp(28px,3vw,40px)] leading-[1.2] font-medium tracking-[-0.025em]">
                  What are we growing today?
                </h2>
                <p className="mt-3 mb-7 text-[15px] text-[var(--stone)]">
                  Your emails, your results, your next move. Ask {assistant}.
                </p>
                <Composer
                  chat={chat?.id ?? null}
                  campaigns={view.campaigns}
                  references={view.references}
                  owner={view.owner}
                  question={question}
                  onQuestion={setQuestion}
                  onSend={send}
                  working={working}
                  campaign={campaign}
                  onCampaign={setCampaign}
                  mcpConnected={view.mcpConnected}
                />
                <div className="mt-8 grid gap-3 sm:grid-cols-3">
                  {starters.map(({ icon: Icon, ...s }) => (
                    <button
                      type="button"
                      key={s.title}
                      onClick={() => {
                        setQuestion(s.prompt)
                        document.getElementById('gros-message')?.focus()
                      }}
                      className="group rounded-2xl bg-[#f7f8f4] p-4 text-left hover:bg-[var(--lime-soft)] focus-visible:outline-2 focus-visible:outline-[var(--forest)]"
                    >
                      <Icon
                        aria-hidden
                        size={20}
                        strokeWidth={1.6}
                        className="mb-5 text-[var(--forest)]"
                      />
                      <span className="block text-sm font-medium">
                        {s.title}
                      </span>
                      <span className="mt-1 block text-xs leading-5 text-[var(--stone)]">
                        {s.detail}
                      </span>
                    </button>
                  ))}
                </div>
                <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[var(--stone)]">
                  <span>Start creating:</span>
                  <Link
                    href="/plan"
                    className="inline-flex items-center gap-1 hover:text-[var(--forest)]"
                  >
                    Build an email
                    <ArrowUpRight size={13} />
                  </Link>
                  <Link
                    href="/inspiration"
                    className="inline-flex items-center gap-1 hover:text-[var(--forest)]"
                  >
                    Find inspiration
                    <ArrowUpRight size={13} />
                  </Link>
                  <Link
                    href="/audiences"
                    className="inline-flex items-center gap-1 hover:text-[var(--forest)]"
                  >
                    Choose an audience
                    <ArrowUpRight size={13} />
                  </Link>
                </div>
              </div>
            ) : (
              <>
                <div className="mx-auto w-full max-w-[840px] flex-1 px-6 pt-8 pb-6 sm:px-10">
                  {chat?.earlier !== null && chat?.earlier !== undefined ? (
                    <Link
                      href={
                        `/gros?chat=${chat.id}&before=${chat.earlier}` as Route
                      }
                      className="mb-6 block text-center text-xs text-[var(--stone)] underline"
                    >
                      Show earlier messages
                    </Link>
                  ) : null}
                  <ol aria-label="Messages" className="space-y-9">
                    {chat?.messages.map((m) => (
                      <li
                        key={m.id}
                        className={
                          m.fromGros
                            ? 'min-w-0'
                            : 'ml-auto max-w-[85%] rounded-[20px] bg-[#f2f3ee] px-5 py-3'
                        }
                      >
                        {m.fromGros ? (
                          <>
                            <p className="mb-3 text-xs font-semibold text-[var(--forest)]">
                              {assistant}
                            </p>
                            {m.turn === turnId &&
                            turnState &&
                            ['queued', 'running'].includes(turnState.status) ? (
                              <p
                                role="status"
                                className="py-3 text-sm text-[var(--stone)]"
                              >
                                {turnState.progress}…
                              </p>
                            ) : (
                              <>
                                <AnswerBody
                                  owner={view.owner}
                                  chat={chat?.id}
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
                          </>
                        )}
                      </li>
                    ))}
                    {optimistic &&
                    (chat?.messages.length ?? 0) <= optimistic.baseCount ? (
                      <>
                        <li className="ml-auto max-w-[85%] rounded-[20px] bg-[#f2f3ee] px-5 py-3">
                          <p className="text-[15px] leading-7 break-words whitespace-pre-wrap">
                            {optimistic.question}
                          </p>
                        </li>
                        <li className="min-w-0">
                          <p className="mb-3 text-xs font-semibold text-[var(--forest)]">
                            {assistant}
                          </p>
                          {optimistic.body ? (
                            <>
                              <AnswerBody
                                body={optimistic.body}
                                owner={view.owner}
                                chat={chat?.id}
                              />
                              <CopyAnswer body={optimistic.body} />
                            </>
                          ) : (
                            <p
                              role="status"
                              className="py-3 text-sm text-[var(--stone)]"
                            >
                              {turnState?.progress ?? 'Reading your question'}…
                            </p>
                          )}
                        </li>
                      </>
                    ) : null}
                  </ol>
                  {followUps && !working ? (
                    <div className="mt-5 flex flex-wrap gap-2">
                      {followUps.map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => {
                            setQuestion(s)
                            document.getElementById('gros-message')?.focus()
                          }}
                          className="rounded-lg border border-[var(--line)] px-3 py-2 text-xs text-[var(--stone)] hover:bg-[var(--mist)]"
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {chat?.paged ? (
                    <Link
                      href={`/gros?chat=${chat.id}` as Route}
                      className="mt-5 block text-xs underline"
                    >
                      Show latest messages
                    </Link>
                  ) : null}
                  {proposals}
                </div>
                <div className="sticky bottom-0 z-10 bg-white px-6 pt-3 pb-5 sm:px-10">
                  <div className="mx-auto w-full max-w-[760px]">
                    <Composer
                      chat={chat?.id ?? null}
                      campaigns={view.campaigns}
                      references={view.references}
                      owner={view.owner}
                      question={question}
                      onQuestion={setQuestion}
                      onSend={send}
                      working={working}
                      campaign={campaign}
                      onCampaign={setCampaign}
                      mcpConnected={view.mcpConnected}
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
}
