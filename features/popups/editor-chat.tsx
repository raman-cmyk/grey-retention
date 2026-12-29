'use client'

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { ArrowRight, Undo2, X } from 'lucide-react'
import { editPopup } from './edit-action'
import { popupTools } from './tools'
import { takeFirstRequest } from './first-request'
import {
  offerCode,
  offerInline,
  offerLabel,
  type PopupContent,
  type PopupOffer
} from './content'
import styles from './editor.module.css'

export type ChatTool = (typeof popupTools)[number]
export type PopupChatHandle = { openTool: (tool: ChatTool) => void }
type Message = { role: 'user' | 'assistant'; text: string; tool?: ChatTool }
const toolLabels: Record<ChatTool, string> = {
  text: 'Edit text',
  photo: 'Swap the photo',
  offer: 'Change the offer',
  style: 'Brand style',
  setup: 'Signup setup',
  teaser: 'Teaser settings',
  success: 'Success settings'
}

/** A tool opened from a button leaves nothing in the chat when it closes. */
const withoutTools = (all: Message[]) =>
  all
    .filter((m) => !(m.tool && m.text === toolLabels[m.tool]))
    .map((m) => ({ ...m, tool: undefined }))

/** Direct visibility choices never need an AI edit. */
export function popupCodeChoice(request: string): boolean | null {
  const text = request
    .trim()
    .replace(/[.!]+$/, '')
    .replace(/’/g, "'")
    .replace(/^i (?:don't|do not) (?:want to|wanna) show /i, "don't show ")
  if (
    /^(?:please\s+)?(?:(?:hide|remove|disable|turn off) (?:the |my )?(?:discount |coupon )?code(?: (?:at the end|after sign[ -]?up|on success))?|(?:don't|do not) show (?:the |my )?(?:discount |coupon )?code(?: (?:at the end|after sign[ -]?up|on success))?|no (?:discount |coupon )?code(?: at the end)?)(?: please)?$/i.test(
      text
    )
  )
    return false
  if (
    /^(?:please\s+)?(?:show|enable|turn on) (?:the |my )?(?:discount |coupon )?code(?: (?:at the end|after sign[ -]?up|on success))?(?: please)?$/i.test(
      text
    )
  )
    return true
  return null
}

/** Only unambiguous on/off requests bypass the model. Other edits stay scoped. */
export function popupTeaserChoice(request: string): boolean | null {
  const text = request
    .trim()
    .replace(/[.!]+$/, '')
    .replace(/’/g, "'")
  if (
    /^(?:please\s+)?(?:(?:remove|hide|disable|turn off) (?:the |my |a )?teaser|no teaser|(?:i (?:don't|do not) (?:want|wanna keep)|(?:don't|do not) show) (?:a |the |my )?teaser)(?: please)?$/i.test(
      text
    )
  )
    return false
  if (
    /^(?:please\s+)?(?:add|show|enable|turn on) (?:the |my |a )?teaser(?: please)?$/i.test(
      text
    )
  )
    return true
  return null
}

/**
 * Opens a control at once, without spending AI, only when he asks for nothing
 * else ("change the photo"). Any other words are a request GROS reads whole
 * (GROS-ASK-002): "change the offer text to…" is about the text.
 */
export function popupChatTool(request: string): ChatTool | null {
  const text = request
    .trim()
    .replace(/[.!]+$/, '')
    .replace(
      /^(?:(?:please|hey|hi|can you|could you|i want to|i wanna|let me|open)\s+)+/i,
      ''
    )
    .replace(/\s+please$/i, '')
  const only = (verbs: string, things: string) =>
    new RegExp(
      `^(?:(?:${verbs})\\s+)?(?:(?:the|my|a|an|another|different|new)\\s+)*(?:${things})$`,
      'i'
    ).test(text)
  if (
    only(
      'change|replace|swap|choose|pick|upload|add|edit|update',
      'photo|image|picture'
    )
  )
    return 'photo'
  if (only('choose|change|edit|update|pick', 'offer|discount|coupon'))
    return 'offer'
  if (
    only(
      'choose|change|edit|update',
      'klaviyo list|signup setup|publishing setup|privacy|privacy link|consent|consent text'
    )
  )
    return 'setup'
  if (/^(teaser settings|edit teaser)$/i.test(text)) return 'teaser'
  if (/^(success settings|edit success|edit success message)$/i.test(text))
    return 'success'
  if (/^(edit text|edit words|text settings)$/i.test(text)) return 'text'
  if (
    /^(brand style|style settings|change fonts|change colours|change colors)$/i.test(
      text
    )
  )
    return 'style'
  return null
}

/** The control to offer when the AI could not make the change. */
export function popupToolHint(request: string): ChatTool | null {
  if (/\b(photo|image|picture|logo)\b/i.test(request)) return 'photo'
  if (/\b(offer|discount|coupon)\b/i.test(request)) return 'offer'
  if (/\b(privacy|consent|klaviyo list|setup)\b/i.test(request)) return 'setup'
  return null
}

/** "your 15% off code, "free shipping"; null for no offer. */
function offerWords(offer: PopupOffer) {
  const label = offerLabel(offer)
  if (!label) return null
  return offerCode(offer)
    ? `your ${offerInline(label)} code`
    : `your ${offerInline(label)} offer`
}

/** What GROS says first: only what is true of this popup. */
export function firstWords(
  content: Pick<PopupContent, 'values' | 'offer'>,
  live = false,
  testing?: string | null,
  toFix = 0
) {
  if (live)
    return testing
      ? `It is live. ${testing}.`
      : 'It is live. Ask me about it, or tell me what to change.'
  if (toFix > 0)
    return `${toFix === 1 ? 'One thing' : `${toFix} things`} before it can go live. Tap Fix and I will open it here.`
  const used = [
    content.values.image ? 'your photo' : null,
    offerWords(content.offer)
  ].filter(Boolean)
  return `Your popup is ready.${used.length ? ` I used ${used.join(' and ')}.` : ''}`
}

export const PopupChat = forwardRef<
  PopupChatHandle,
  {
    id: string
    revision: number
    content: PopupContent
    step: string
    disabled: boolean
    /** The popup is live now. */
    live?: boolean
    /** Things the owner still has to fix first. */
    toFix?: number
    /** "Testing now: Headline, 40% done". */
    testing?: string | null
    /** The draft is loaded: the owner's first words may be applied. */
    ready?: boolean
    /** The owner started chatting: make room. */
    onEngage?: () => void
    renderTool: (tool: ChatTool) => ReactNode
    onChange: (content: PopupContent) => void
  }
>(function PopupChat(
  {
    id,
    revision,
    content,
    step,
    disabled,
    live = false,
    toFix = 0,
    testing,
    ready = false,
    onEngage,
    renderTool,
    onChange
  },
  ref
) {
  const [messages, setMessages] = useState<Message[]>([])
  const [request, setRequest] = useState('')
  const [busy, setBusy] = useState(false)
  const [undo, setUndo] = useState<{
    before: PopupContent
    after: string
  } | null>(null)
  const latest = useRef(content)
  const input = useRef<HTMLTextAreaElement>(null)
  const conversation = useRef<HTMLDivElement>(null)
  const openedTool = useRef<HTMLDivElement>(null)
  const mounted = useRef(true)
  useEffect(() => {
    latest.current = content
  }, [content])
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    conversation.current?.scrollTo?.({ top: conversation.current.scrollHeight })
    // An open tool starts at its title, never below the edge of the panel.
    if (messages.some((m) => m.tool))
      openedTool.current?.scrollIntoView?.({ block: 'start' })
  }, [messages, busy])
  const openTool = (tool: ChatTool) => {
    setMessages((all) => [
      ...withoutTools(all),
      { role: 'assistant', text: toolLabels[tool], tool }
    ])
  }
  useImperativeHandle(ref, () => ({ openTool }))
  const send = async (words = request) => {
    if (busy || disabled || !words.trim()) return
    const asked = words.trim()
    onEngage?.()
    const teaserChoice = popupTeaserChoice(asked)
    const codeChoice = popupCodeChoice(asked)
    const tool = popupChatTool(asked)
    setRequest('')
    if (codeChoice !== null) {
      if (codeChoice && !offerCode(content.offer)) {
        setMessages((all) => [
          ...withoutTools(all),
          { role: 'user', text: asked },
          {
            role: 'assistant',
            text: 'Choose an offer with a code to show one.',
            tool: 'offer'
          }
        ])
        return
      }
      const next = { ...content, success: { showCode: codeChoice } }
      if (JSON.stringify(next) !== JSON.stringify(content)) {
        setUndo({ before: content, after: JSON.stringify(next) })
        onChange(next)
      }
      setMessages((all) => [
        ...withoutTools(all),
        { role: 'user', text: asked },
        {
          role: 'assistant',
          text: codeChoice
            ? 'The success step will show your approved discount code.'
            : 'The success step will show a thank-you without the discount code.'
        }
      ])
      return
    }
    if (teaserChoice !== null) {
      const next = {
        ...content,
        display: { ...content.display, teaser: teaserChoice }
      }
      if (teaserChoice !== content.display.teaser) {
        setUndo({ before: content, after: JSON.stringify(next) })
        onChange(next)
      }
      setMessages((all) => [
        ...withoutTools(all),
        { role: 'user', text: asked },
        {
          role: 'assistant',
          text: teaserChoice
            ? 'Teaser added to your draft.'
            : 'Teaser removed from your draft. The popup still opens on schedule.'
        }
      ])
      return
    }
    if (tool) {
      setMessages((all) => [
        ...withoutTools(all),
        { role: 'user', text: asked },
        { role: 'assistant', text: toolLabels[tool], tool }
      ])
      return
    }
    const before = content
    const fingerprint = JSON.stringify(before)
    setMessages((m) => [...m, { role: 'user', text: asked }])
    setBusy(true)
    try {
      const result = await editPopup({
        id,
        expected: revision,
        request: asked,
        history: messages.slice(-8).map(({ role, text }) => ({ role, text })),
        step,
        content: before
      })
      if (!mounted.current) return
      if (JSON.stringify(latest.current) !== fingerprint) {
        setMessages((m) => [
          ...m,
          {
            role: 'assistant',
            text: 'Your draft changed while I was working. Ask again to edit the latest version.'
          }
        ])
        return
      }
      if (result.content && JSON.stringify(result.content) !== fingerprint) {
        setUndo({ before, after: JSON.stringify(result.content) })
        onChange(result.content)
      }
      const opens = result.error ? popupToolHint(asked) : result.tool
      setMessages((m) => [
        ...(opens ? withoutTools(m) : m),
        {
          role: 'assistant',
          text: result.error ?? result.message ?? 'No changes needed.'
        },
        // What he asked needs a control only he can use: it opens under the
        // answer.
        ...(opens
          ? [
              {
                role: 'assistant' as const,
                text: toolLabels[opens],
                tool: opens
              }
            ]
          : [])
      ])
    } catch {
      if (mounted.current)
        setMessages((m) => [
          ...m,
          {
            role: 'assistant',
            text: 'The edit could not finish. Your popup has not changed. Try again.'
          }
        ])
    } finally {
      if (mounted.current) {
        setBusy(false)
        input.current?.focus()
      }
    }
  }
  // "What popup are we building today?": the words from that box go first.
  const sendRef = useRef(send)
  useEffect(() => {
    sendRef.current = send
  })
  useEffect(() => {
    if (!ready || disabled) return
    const timer = window.setTimeout(() => {
      const words = takeFirstRequest()
      if (words) void sendRef.current(words)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [ready, disabled])
  // Once the chat has started it gets the room of the heading and buttons.
  const started = messages.length > 0
  return (
    <div className={styles.chat}>
      <h2 className={started ? 'sr-only' : undefined}>
        {live ? 'Ask or change anything' : 'Want to change anything?'}
      </h2>
      <div
        ref={conversation}
        className={styles.conversation}
        role="log"
        aria-label="Popup design conversation"
        aria-live="polite"
      >
        <div className={styles.assistantMessage}>
          {firstWords(content, live, testing, toFix)}
        </div>
        {messages.map((m, i) => (
          <div
            key={i}
            className={
              m.role === 'user' ? styles.userMessage : styles.assistantMessage
            }
          >
            <span className="sr-only">
              {m.role === 'user' ? 'You' : 'Popup editor'}:{' '}
            </span>
            {m.tool ? (
              <div ref={openedTool} className={styles.chatTool}>
                <div className={styles.toolHeader}>
                  <strong>{m.text}</strong>
                  <button
                    type="button"
                    aria-label={`Close ${m.text.toLowerCase()}`}
                    onClick={() => setMessages(withoutTools)}
                  >
                    <X size={16} />
                  </button>
                </div>
                {renderTool(m.tool)}
              </div>
            ) : (
              m.text
            )}
          </div>
        ))}
        {busy ? (
          <p role="status" className={styles.thinking}>
            Updating your {step === 'ask' ? 'questions' : step}…
          </p>
        ) : null}
      </div>
      {undo && undo.after === JSON.stringify(content) ? (
        <button
          className={styles.undo}
          type="button"
          disabled={disabled || busy}
          onClick={() => {
            onChange(undo.before)
            setUndo(null)
          }}
        >
          <Undo2 size={14} />
          Undo last change
        </button>
      ) : null}
      <div className={styles.chatFoot}>
        {started ? null : (
          <div
            className={styles.chatTools}
            role="group"
            aria-label="Popup chat tools"
          >
            {(['offer', 'photo', 'text', 'style'] as const).map((tool) => (
              <button
                key={tool}
                type="button"
                disabled={busy}
                onClick={() => {
                  onEngage?.()
                  openTool(tool)
                }}
              >
                {toolLabels[tool]}
              </button>
            ))}
          </div>
        )}
        <form
          className={styles.composer}
          onSubmit={(e) => {
            e.preventDefault()
            void send()
          }}
        >
          <label className="sr-only" htmlFor="popup-chat-request">
            Describe a popup change
          </label>
          <textarea
            id="popup-chat-request"
            ref={input}
            value={request}
            onChange={(e) => setRequest(e.target.value)}
            disabled={disabled || busy}
            placeholder={
              live ? 'Ask GROS about this popup' : 'Tell GROS what to change'
            }
            rows={1}
            onFocus={onEngage}
            onClick={onEngage}
            maxLength={2000}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault()
                void send()
              }
            }}
          />
          <button
            type="submit"
            aria-label="Send popup change"
            disabled={disabled || busy || !request.trim()}
          >
            <ArrowRight size={20} aria-hidden="true" />
          </button>
        </form>
      </div>
    </div>
  )
})
