'use client'
/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef, useState } from 'react'
import type { Route } from 'next'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { ChatBar } from '@/components/ui/chat-bar'
import type { DraftRevision } from './draft-revision'

export type DesignMessage = { role: 'assistant' | 'user'; text: string }
export type DesignRevisionReply =
  { draftRevision: DraftRevision; revision?: number } | { error: string }

function readHistory(id: string): DesignMessage[] {
  try {
    const stored: unknown = JSON.parse(
      sessionStorage.getItem(`gros-design-chat:${id}`) ?? '[]'
    )
    if (Array.isArray(stored))
      return stored
        .filter(
          (item): item is DesignMessage =>
            !!item &&
            ['assistant', 'user'].includes(item.role) &&
            typeof item.text === 'string' &&
            item.text.length <= 600
        )
        .slice(-24)
  } catch {}
  return []
}

function readWaiting(id: string) {
  try {
    return sessionStorage.getItem(`gros-design-waiting:${id}`) ?? ''
  } catch {
    return ''
  }
}

const ideas = [
  { label: 'Shorter copy', text: 'Make the email copy shorter.' },
  { label: 'Swap a product', text: 'Help me swap a product.' },
  {
    label: 'Change the button',
    text: 'Suggest a clearer label for the main button.'
  }
]

export function DesignConversation({
  id,
  revision,
  editable,
  building,
  busy,
  suggest,
  apply,
  changeProducts,
  productHref,
  addSection
}: {
  id: string
  revision: number
  editable: boolean
  building: boolean
  busy: boolean
  suggest: (
    instruction: string,
    history: DesignMessage[]
  ) => Promise<DesignRevisionReply>
  apply: (revision: DraftRevision) => Promise<boolean>
  changeProducts?: () => void
  productHref?: Route
  addSection: () => void
}) {
  const [messages, setMessages] = useState(() => readHistory(id))
  const [pending, setPending] = useState<DraftRevision | null>(null)
  const [suggestedAt, setSuggestedAt] = useState<number | null>(null)
  const [instruction, setInstruction] = useState('')
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  // What he asks while the email is still being built waits for the design.
  const [waiting, setWaiting] = useState(() => readWaiting(id))
  const canAsk = editable || building
  const input = useRef<HTMLTextAreaElement>(null)
  const transcript = useRef<HTMLDivElement>(null)
  const sending = useRef(false)
  useEffect(() => {
    try {
      sessionStorage.setItem(
        `gros-design-chat:${id}`,
        JSON.stringify(messages.slice(-24))
      )
    } catch {}
    const log = transcript.current
    if (log) log.scrollTop = log.scrollHeight
  }, [id, messages, working, pending])

  const room = 400 - (waiting ? waiting.length + 1 : 0)
  function keep(words: string) {
    setWaiting(words)
    try {
      sessionStorage.setItem(`gros-design-waiting:${id}`, words)
    } catch {}
  }
  function send() {
    const question = instruction.trim()
    if (!canAsk || !question || busy || sending.current) return
    setInstruction('')
    setError('')
    setMessages((items) => [
      ...items,
      { role: 'user', text: question },
      ...(editable
        ? []
        : [
            {
              role: 'assistant' as const,
              text: 'Noted. I’ll do it when the email is ready.'
            }
          ])
    ])
    if (editable) void ask(question)
    else keep(waiting ? `${waiting}\n${question}` : question)
  }
  async function ask(question: string) {
    sending.current = true
    setPending(null)
    setWorking(true)
    try {
      const result: DesignRevisionReply =
        question === ideas[1]!.text
          ? {
              draftRevision: {
                reply:
                  'Choose a new product in the campaign brief and build a version with its approved images and links.',
                changes: [],
                next: 'products'
              }
            }
          : await suggest(question, messages.slice(-8))
      if ('error' in result) throw new Error(result.error)
      setMessages((items) => [
        ...items,
        { role: 'assistant', text: result.draftRevision.reply }
      ])
      setPending(result.draftRevision)
      setSuggestedAt(result.revision ?? revision)
    } catch (e) {
      setInstruction(question)
      setError(e instanceof Error ? e.message : 'GROS could not load a reply.')
    } finally {
      setWorking(false)
      sending.current = false
    }
  }

  const askRef = useRef(ask)
  useEffect(() => {
    askRef.current = ask
  })
  useEffect(() => {
    if (!editable || !waiting || busy) return
    const timer = window.setTimeout(() => {
      if (sending.current) return
      keep('')
      void askRef.current(waiting)
    }, 0)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editable, waiting, busy])

  // The ideas are for an empty conversation.
  const started = messages.some(({ role }) => role === 'user')
  return (
    <section className="reference-design-chat" aria-label="Talk to GROS">
      <div
        className="reference-chat-transcript"
        role="log"
        aria-label="GROS conversation"
        ref={transcript}
      >
        <p className="reference-chat-bubble">
          {building
            ? 'I’m building your email. Want to change anything?'
            : editable
              ? 'Your email is ready. Want to change anything?'
              : 'This email can’t be edited right now.'}
        </p>
        {started ? null : (
          <div className="reference-chat-ideas">
            {ideas.map(({ label, text }) => (
              <button
                key={label}
                type="button"
                disabled={working || busy}
                onClick={() => {
                  setInstruction(text)
                  input.current?.focus()
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {messages.map(({ role, text }, index) => (
          <p
            key={index}
            className={`reference-chat-bubble ${role === 'user' ? 'reference-chat-user' : ''}`}
          >
            <span className="sr-only">
              {role === 'user' ? 'You' : 'GROS'}:{' '}
            </span>
            {text}
          </p>
        ))}
        {working ? (
          <p className="reference-chat-bubble" role="status">
            GROS is reviewing your draft…
          </p>
        ) : null}
        {pending?.changes.length || pending?.pictures?.length ? (
          <div className="reference-chat-bubble reference-chat-proposal">
            <ul>
              {pending.pictures?.map((picture) => (
                <li key={`picture-${picture.position}`}>
                  <img
                    className="reference-chat-picture"
                    src={picture.to}
                    alt={picture.alt || 'New picture'}
                  />
                </li>
              ))}
              {pending.changes.map((change, index) => (
                <li key={index}>
                  {change.target === 'line'
                    ? 'Email copy'
                    : change.target === 'subject'
                      ? 'Subject'
                      : 'Preview'}{' '}
                  · {change.text}
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="reference-secondary"
              disabled={
                !editable || busy || working || suggestedAt !== revision
              }
              onClick={async () => {
                if (!(await apply(pending))) return
                setMessages((items) => [
                  ...items,
                  { role: 'assistant', text: 'Your version has been updated.' }
                ])
                setPending(null)
              }}
            >
              Apply changes
            </button>
            {suggestedAt !== revision ? (
              <p role="status">
                The draft changed. Ask GROS to review the latest version.
              </p>
            ) : null}
          </div>
        ) : null}
        {pending?.next === 'products' && changeProducts ? (
          <button
            type="button"
            className="reference-secondary reference-chat-action"
            onClick={changeProducts}
          >
            Choose products
          </button>
        ) : null}
        {pending?.next === 'products' && !changeProducts && productHref ? (
          <Link
            className="reference-secondary reference-chat-action"
            href={productHref}
          >
            Choose products
          </Link>
        ) : null}
        {pending?.next === 'section' ? (
          <button
            type="button"
            className="reference-secondary reference-chat-action"
            onClick={addSection}
          >
            Choose a section
          </button>
        ) : null}
        {error ? (
          <p role="alert" className="reference-chat-bubble">
            {error}
          </p>
        ) : null}
      </div>
      <ChatBar
        inputRef={input}
        label="Tell GROS what to change"
        sendLabel="Send to GROS"
        placeholder="Tell GROS what to change"
        maxLength={editable ? 400 : Math.max(room, 1)}
        value={instruction}
        onChange={setInstruction}
        onSend={send}
        disabled={working}
        canSend={
          canAsk &&
          !!instruction.trim() &&
          !busy &&
          (editable || instruction.trim().length <= room)
        }
      />
    </section>
  )
}
