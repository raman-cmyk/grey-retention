'use client'

import { useEffect, useRef, useState } from 'react'
import { ChatBar } from '@/components/ui/chat-bar'
import { editPopup } from './edit-action'
import type { popupTools } from './tools'
import { takeFirstRequest } from './first-request'
import {
  offerCode,
  offerInline,
  offerLabel,
  type PopupContent,
  type PopupOffer
} from './content'
import type { Visitor } from './visitors'
import styles from './editor-chat.module.css'

export type ChatTool = (typeof popupTools)[number]
type Message = {
  role: 'user' | 'assistant'
  text: string
  /** The answer needs a control: one button opens it. */
  opens?: ChatTool
}
/** The quick buttons, and what a button under an answer says. */
const toolLabels: Record<ChatTool, string> = {
  text: 'Edit text',
  photo: 'Swap the photo',
  offer: 'Change the offer',
  style: 'Brand style',
  setup: 'Open Rules',
  teaser: 'Open the button settings',
  success: 'Edit the last page'
}
/** GROS's answer when he asks for nothing but a control. */
const toolWords: Record<ChatTool, string> = {
  text: 'The words are open.',
  photo: 'Your photos are open.',
  offer: 'Your offers are open.',
  style: 'Your colors and fonts are open.',
  setup: 'The rules are open.',
  teaser: 'The button settings are open.',
  success: 'The last page is open.'
}
const quickTools = ['offer', 'photo', 'text', 'style'] as const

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
    return `${toFix === 1 ? 'One thing' : `${toFix} things`} to fix before it can go live. Press Fix at the top.`
  const used = [
    content.values.image ? 'your photo' : null,
    offerWords(content.offer)
  ].filter(Boolean)
  return `Your popup is ready.${used.length ? ` I used ${used.join(' and ')}.` : ''}`
}

/** Only the last words go along, each within what the server takes. */
const historyOf = (messages: Message[]) =>
  messages
    .slice(-8)
    .map(({ role, text }) => ({ role, text: text.slice(0, 2000) }))

export function PopupChat({
  id,
  revision,
  content,
  visitor = null,
  step,
  shown = true,
  disabled,
  live = false,
  toFix = 0,
  testing,
  ready = false,
  onOpenTool,
  onApply
}: {
  id: string
  revision: number
  /** The popup as this visitor sees it. */
  content: PopupContent
  visitor?: Visitor | null
  step: string
  /** The chat is the part in view. */
  shown?: boolean
  disabled: boolean
  /** The popup is live now. */
  live?: boolean
  /** Things the owner still has to fix first. */
  toFix?: number
  /** "Testing now: Headline, 40% done". */
  testing?: string | null
  /** The draft is loaded: the owner's first words may be applied. */
  ready?: boolean
  /** Opens a control in its own part of the editor. */
  onOpenTool: (tool: ChatTool) => void
  /**
   * Puts an edit on the draft as it is now. False when the draft moved on
   * and the edit no longer fits.
   */
  onApply: (
    before: PopupContent,
    after: PopupContent,
    visitor: Visitor | null
  ) => boolean
}) {
  const [messages, setMessages] = useState<Message[]>([])
  const [request, setRequest] = useState('')
  const [busy, setBusy] = useState(false)
  const conversation = useRef<HTMLDivElement>(null)
  const mounted = useRef(true)
  const saved = useRef(revision)
  useEffect(() => {
    saved.current = revision
  }, [revision])
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    // An answer that came while another part was open is in view on return.
    if (shown)
      conversation.current?.scrollTo?.({
        top: conversation.current.scrollHeight
      })
  }, [messages, busy, shown])
  const say = (...next: Message[]) => setMessages((all) => [...all, ...next])
  const answer = (text: string, opens?: ChatTool): Message => ({
    role: 'assistant',
    text,
    ...(opens ? { opens } : {})
  })

  /** Clear on/off choices and controls: done here, without spending AI. */
  const direct = (asked: string): Message | null => {
    const code = popupCodeChoice(asked)
    if (code !== null) {
      if (code && !offerCode(content.offer))
        return answer('Choose an offer with a code to show one.', 'offer')
      onApply(content, { ...content, success: { showCode: code } }, visitor)
      return answer(
        code
          ? 'The success step will show your approved discount code.'
          : 'The success step will show a thank-you without the discount code.'
      )
    }
    const teaser = popupTeaserChoice(asked)
    if (teaser !== null) {
      onApply(
        content,
        { ...content, display: { ...content.display, teaser } },
        visitor
      )
      return answer(
        teaser
          ? 'Teaser added to your draft.'
          : 'Teaser removed from your draft. The popup still opens on schedule.'
      )
    }
    const tool = popupChatTool(asked)
    if (!tool) return null
    onOpenTool(tool)
    return answer(toolWords[tool], tool)
  }

  const send = async (words = request) => {
    const asked = words.trim()
    if (busy || disabled || !asked) return
    setRequest('')
    const done = direct(asked)
    if (done) return say({ role: 'user', text: asked }, done)
    say({ role: 'user', text: asked })
    setBusy(true)
    // His words come back to the box, unless he is writing something new.
    const giveBack = () => setRequest((now) => now || asked)
    const ask = () => {
      const expected = saved.current
      return editPopup({
        id,
        expected,
        request: asked,
        history: historyOf(messages),
        step,
        content
      }).then((result) => ({ result, expected }))
    }
    try {
      let { result, expected } = await ask()
      // He saved in between: the same request again, on the new version.
      if (mounted.current && result.error && saved.current !== expected)
        ({ result, expected } = await ask())
      if (!mounted.current) return
      if (result.error) {
        giveBack()
        say(answer(result.error, popupToolHint(asked) ?? undefined))
        return
      }
      const changes =
        result.content &&
        JSON.stringify(result.content) !== JSON.stringify(content)
      if (changes && !onApply(content, result.content!, visitor)) {
        giveBack()
        say(
          answer(
            'Your popup changed while I was working, so I left it as it is. Send it again.'
          )
        )
        return
      }
      say(answer(result.message ?? 'No changes needed.', result.tool))
    } catch {
      if (!mounted.current) return
      giveBack()
      say(
        answer(
          'The edit could not finish. Your popup has not changed. Try again.'
        )
      )
    } finally {
      if (mounted.current) setBusy(false)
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

  const started = messages.length > 0
  return (
    <div className={styles.chat}>
      <h2 className="sr-only">
        {live ? 'Ask or change anything' : 'Want to change anything?'}
      </h2>
      <div
        ref={conversation}
        className={styles.log}
        role="log"
        aria-label="Popup design conversation"
        aria-live="polite"
        tabIndex={-1}
      >
        <div className={styles.gros}>
          <p>{firstWords(content, live, testing, toFix)}</p>
        </div>
        {started ? null : (
          <div
            className={styles.quick}
            role="group"
            aria-label="Popup chat tools"
          >
            {quickTools.map((tool) => (
              <button key={tool} type="button" onClick={() => onOpenTool(tool)}>
                {toolLabels[tool]}
              </button>
            ))}
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={m.role === 'user' ? styles.me : styles.gros}>
            <span className="sr-only">
              {m.role === 'user' ? 'You' : 'GROS'}:{' '}
            </span>
            <p>{m.text}</p>
            {m.opens ? (
              <button type="button" onClick={() => onOpenTool(m.opens!)}>
                {toolLabels[m.opens]}
              </button>
            ) : null}
          </div>
        ))}
        {busy ? (
          <div role="status" className={styles.busy}>
            <span className="sr-only">GROS is changing your popup</span>
            <i aria-hidden="true" />
            <i aria-hidden="true" />
            <i aria-hidden="true" />
          </div>
        ) : null}
      </div>
      <ChatBar
        value={request}
        onChange={setRequest}
        onSend={() => void send()}
        label="Describe a popup change"
        formLabel="Change this popup"
        sendLabel="Send popup change"
        placeholder={
          live ? 'Ask GROS about this popup' : 'Tell GROS what to change'
        }
        disabled={disabled}
        canSend={!busy && !!request.trim()}
        busy={busy}
        maxLength={2000}
      />
    </div>
  )
}
