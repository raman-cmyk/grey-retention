'use client'

import { useLayoutEffect, useRef, type TextareaHTMLAttributes } from 'react'
import styles from './panel-words.module.css'

/** A text field as tall as its text, so nothing is ever cut off. */
export function GrowingText({
  onText,
  ...props
}: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange'> & {
  onText: (value: string) => void
}) {
  const box = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = box.current
    // The stylesheet does it where the browser can (`field-sizing`).
    if (!el || globalThis.CSS?.supports?.('field-sizing', 'content')) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + 2}px`
  }, [props.value])
  return (
    <textarea
      {...props}
      ref={box}
      rows={1}
      className={styles.input}
      onChange={(e) => onText(e.target.value)}
      onKeyDown={(e) => {
        // One paragraph: the popup never shows a line break.
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.preventDefault()
      }}
    />
  )
}
