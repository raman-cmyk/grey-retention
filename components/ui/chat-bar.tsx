'use client'

import { ArrowUp } from 'lucide-react'
import type { ClipboardEvent, ReactNode, Ref } from 'react'
import { cn } from '@/lib/utils'
import styles from './chat-bar.module.css'

/**
 * CHAT-ROOM-001: the one box to write in for every chat with GROS. One line
 * high; it grows with the text and then scrolls. It keeps no text itself,
 * because several chats fill it in or give the text back when sending fails.
 */
export function ChatBar({
  value,
  onChange,
  onSend,
  label,
  formLabel = 'Message GROS',
  sendLabel = 'Send',
  placeholder,
  disabled = false,
  canSend = true,
  busy = false,
  maxLength,
  id,
  name,
  inputRef,
  onFocus,
  onPaste,
  start,
  above,
  className
}: {
  value: string
  onChange: (text: string) => void
  /** Only called when there is something to send and `canSend` is true. */
  onSend: () => void
  /** Accessible name of the box. */
  label: string
  formLabel?: string
  sendLabel?: string
  placeholder?: string
  /** Nothing can be typed right now. */
  disabled?: boolean
  /** False while he may type but not send yet. */
  canSend?: boolean
  /** The send button shows that it works. */
  busy?: boolean
  maxLength?: number
  id?: string
  name?: string
  inputRef?: Ref<HTMLTextAreaElement>
  onFocus?: () => void
  onPaste?: (event: ClipboardEvent<HTMLTextAreaElement>) => void
  /** Small round buttons before the text, like attach. */
  start?: ReactNode
  /** Goes above the text, like attached files. */
  above?: ReactNode
  className?: string
}) {
  const ready = canSend && !disabled
  return (
    <form
      aria-label={formLabel}
      className={cn(styles.bar, className)}
      onSubmit={(event) => {
        event.preventDefault()
        if (ready) onSend()
      }}
    >
      {above ? <div className={styles.above}>{above}</div> : null}
      <div className={styles.line}>
        {start}
        <textarea
          ref={inputRef}
          id={id}
          name={name}
          rows={1}
          aria-label={label}
          placeholder={placeholder}
          maxLength={maxLength}
          disabled={disabled}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onFocus={onFocus}
          onPaste={onPaste}
          onKeyDown={(event) => {
            if (
              event.key !== 'Enter' ||
              event.shiftKey ||
              // Enter that ends a Japanese or Chinese word; Safari says 229.
              event.nativeEvent.isComposing ||
              event.keyCode === 229
            )
              return
            event.preventDefault()
            if (ready) onSend()
          }}
        />
        <button
          type="submit"
          aria-label={sendLabel}
          aria-busy={busy || undefined}
          disabled={!ready}
          className={styles.send}
        >
          <ArrowUp size={20} aria-hidden="true" />
        </button>
      </div>
    </form>
  )
}

/** The look of a round button in the `start` slot. */
export const chatBarButton = styles.tool
