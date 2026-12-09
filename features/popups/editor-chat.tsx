'use client'

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode
} from 'react'
import {
  ArrowUp,
  ImagePlus,
  MessageSquare,
  Palette,
  Settings2,
  Tag,
  Type,
  Undo2,
  X
} from 'lucide-react'
import { editPopup } from './edit-action'
import type { PopupContent } from './content'
import styles from './editor.module.css'

export type ChatTool =
  'text' | 'photo' | 'offer' | 'style' | 'setup' | 'teaser' | 'success'
export type PopupChatHandle = { openTool: (tool: ChatTool) => void }
type Message = { role: 'user' | 'assistant'; text: string; tool?: ChatTool }
const toolLabels: Record<ChatTool, string> = {
  text: 'Edit text',
  photo: 'Change image',
  offer: 'Choose offer',
  style: 'Brand style',
  setup: 'Signup setup',
  teaser: 'Teaser settings',
  success: 'Success settings'
}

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

/** Deterministic tool requests open controls immediately without spending AI. */
export function popupChatTool(request: string): ChatTool | null {
  if (
    /\b(change|replace|swap|choose|pick|upload|add|remove|edit|update)\b.*\b(photo|image|picture|logo)\b/i.test(
      request
    )
  )
    return 'photo'
  if (
    /\b(choose|change|edit|update)\b.*\b(offer|discount|coupon)\b/i.test(
      request
    )
  )
    return 'offer'
  if (
    /\b(privacy|consent|klaviyo list|signup setup|publishing setup)\b/i.test(
      request
    )
  )
    return 'setup'
  if (/^(teaser settings|edit teaser)$/i.test(request.trim())) return 'teaser'
  if (
    /^(success settings|edit success|edit success message)$/i.test(
      request.trim()
    )
  )
    return 'success'
  if (/^(edit text|edit words|text settings)$/i.test(request.trim()))
    return 'text'
  if (
    /^(brand style|style settings|change fonts|change colours|change colors)$/i.test(
      request.trim()
    )
  )
    return 'style'
  return null
}

export const PopupChat = forwardRef<
  PopupChatHandle,
  {
    id: string
    revision: number
    content: PopupContent
    step: string
    disabled: boolean
    renderTool: (tool: ChatTool) => ReactNode
    onChange: (content: PopupContent) => void
  }
>(function PopupChat(
  { id, revision, content, step, disabled, renderTool, onChange },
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
  }, [messages, busy])
  const openTool = (tool: ChatTool) => {
    setMessages((all) => [
      ...all.map((m) => ({ ...m, tool: undefined })),
      { role: 'assistant', text: toolLabels[tool], tool }
    ])
  }
  useImperativeHandle(ref, () => ({ openTool }))
  const send = async () => {
    if (busy || disabled || !request.trim()) return
    const asked = request.trim()
    const teaserChoice = popupTeaserChoice(asked)
    const codeChoice = popupCodeChoice(asked)
    const tool = popupChatTool(asked)
    setRequest('')
    if (codeChoice !== null) {
      if (codeChoice && content.offer.mode !== 'code') {
        setMessages((all) => [
          ...all.map((m) => ({ ...m, tool: undefined })),
          { role: 'user', text: asked },
          {
            role: 'assistant',
            text: 'Choose an approved offer to show a discount code.',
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
        ...all.map((m) => ({ ...m, tool: undefined })),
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
        ...all.map((m) => ({ ...m, tool: undefined })),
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
        ...all.map((m) => ({ ...m, tool: undefined })),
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
      setMessages((m) => [
        ...m,
        {
          role: 'assistant',
          text: result.error ?? result.message ?? 'No changes needed.'
        }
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
  const starters =
    step === 'teaser'
      ? ['Make the teaser more subtle', 'Move it to the bottom right']
      : step === 'ask'
        ? ['Make these questions more useful', 'Keep only two questions']
        : step === 'success'
          ? [
              'Make the thank-you feel more personal',
              'Shorten the success message'
            ]
          : ['Make the headline punchier', 'Match my brand’s fonts and colours']
  return (
    <div className={styles.chat}>
      <div
        ref={conversation}
        className={styles.conversation}
        role="log"
        aria-label="Popup design conversation"
        aria-live="polite"
      >
        {!messages.length ? (
          <div className={styles.chatEmpty}>
            <MessageSquare size={22} strokeWidth={1.5} />
            <h3>What would you change?</h3>
            <div className={styles.starters}>
              {starters.map((text) => (
                <button
                  key={text}
                  type="button"
                  disabled={disabled || busy}
                  onClick={() => {
                    setRequest(text)
                    input.current?.focus()
                  }}
                >
                  {text}
                  <ArrowUp size={14} />
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m, i) => (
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
                <div className={styles.chatTool}>
                  <div className={styles.toolHeader}>
                    <strong>{m.text}</strong>
                    <button
                      type="button"
                      aria-label={`Close ${m.text.toLowerCase()}`}
                      onClick={() =>
                        setMessages((all) =>
                          all.map((message, n) =>
                            n === i ? { ...message, tool: undefined } : message
                          )
                        )
                      }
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
          ))
        )}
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
      <div
        className={styles.chatTools}
        role="group"
        aria-label="Popup chat tools"
      >
        {(
          [
            ['text', 'Text', Type],
            ['photo', 'Photo', ImagePlus],
            ['offer', 'Offer', Tag],
            ['style', 'Style', Palette],
            ['setup', 'Setup', Settings2]
          ] as const
        ).map(([tool, label, Icon]) => (
          <button
            key={tool}
            type="button"
            aria-label={toolLabels[tool]}
            disabled={busy}
            onClick={() => openTool(tool)}
          >
            <Icon size={14} />
            {label}
          </button>
        ))}
      </div>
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
          placeholder="Make changes to your popup…"
          rows={2}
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
        <div>
          <span>AI edits use your allowance</span>
          <button
            type="submit"
            aria-label="Send popup change"
            disabled={disabled || busy || !request.trim()}
          >
            <ArrowUp size={18} />
          </button>
        </div>
      </form>
    </div>
  )
})
