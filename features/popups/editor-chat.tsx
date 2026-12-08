'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowUp, MessageSquare, Undo2 } from 'lucide-react'
import { editPopup } from './edit-action'
import type { PopupContent } from './content'
import styles from './editor.module.css'

type Message = { role: 'user' | 'assistant'; text: string }

export function PopupChat({
  id,
  revision,
  content,
  step,
  disabled,
  onChange
}: {
  id: string
  revision: number
  content: PopupContent
  step: string
  disabled: boolean
  onChange: (content: PopupContent) => void
}) {
  const [messages, setMessages] = useState<Message[]>([])
  const [request, setRequest] = useState('')
  const [busy, setBusy] = useState(false)
  const [undo, setUndo] = useState<{
    before: PopupContent
    after: string
  } | null>(null)
  const latest = useRef(content)
  useEffect(() => {
    latest.current = content
  }, [content])
  const input = useRef<HTMLTextAreaElement>(null)
  const send = async () => {
    if (busy || disabled || !request.trim()) return
    const asked = request.trim()
    const before = content
    const fingerprint = JSON.stringify(before)
    setMessages((m) => [...m, { role: 'user', text: asked }])
    setRequest('')
    setBusy(true)
    try {
      const result = await editPopup({
        id,
        expected: revision,
        request: asked,
        history: messages.slice(-8),
        step,
        content: before
      })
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
      setMessages((m) => [
        ...m,
        {
          role: 'assistant',
          text: 'The edit could not finish. Your popup has not changed. Try again.'
        }
      ])
    } finally {
      setBusy(false)
      input.current?.focus()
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
        className={styles.conversation}
        role="log"
        aria-label="Popup design conversation"
        aria-live="polite"
      >
        {!messages.length ? (
          <div className={styles.chatEmpty}>
            <MessageSquare size={24} strokeWidth={1.5} />
            <h3>What would you change?</h3>
            <p>
              Talk to GROS about this popup. Changes appear in your preview.
            </p>
            <div className={styles.starters}>
              {starters.map((text) => (
                <button
                  key={text}
                  type="button"
                  disabled={disabled}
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
                {m.role === 'user' ? 'You' : 'GROS'}:{' '}
              </span>
              {m.text}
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
          placeholder={`Ask GROS to change ${step === 'ask' ? 'these questions' : `this ${step === 'game' ? 'design' : step}`}…`}
          rows={3}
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
          <span>Edits use your AI allowance</span>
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
}
