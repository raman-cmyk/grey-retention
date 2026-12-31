'use client'

import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import shell from './editor-shell.module.css'

export type NoticeButton = { label: string; run: () => void }

/** How long a "done" message stays; anything with a choice waits for him. */
export const noticeMs = 6000

/**
 * POP-EDIT-001: one message over the bottom of the popup editor. It floats,
 * so nothing moves when it comes or goes.
 */
export function EditorNotice({
  text,
  tone = 'done',
  buttons = [],
  onClose
}: {
  text: string
  tone?: 'done' | 'bad'
  buttons?: NoticeButton[]
  onClose?: () => void
}) {
  const passing = tone === 'done' && !buttons.length
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    if (!passing) return
    const timer = window.setTimeout(() => close.current?.(), noticeMs)
    return () => window.clearTimeout(timer)
  }, [passing, text])
  return (
    <div className={shell.notice} data-tone={tone}>
      <p role={tone === 'bad' ? 'alert' : 'status'}>{text}</p>
      {buttons.map((b) => (
        <button key={b.label} type="button" onClick={b.run}>
          {b.label}
        </button>
      ))}
      {onClose ? (
        <button
          type="button"
          aria-label="Hide this message"
          className={shell.noticeClose}
          onClick={onClose}
        >
          <X size={16} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}
