'use client'

import { useEffect, useRef } from 'react'

const textField = (x: EventTarget | null): x is HTMLElement =>
  x instanceof HTMLTextAreaElement ||
  (x instanceof HTMLInputElement &&
    !['checkbox', 'radio', 'button', 'color', 'range', 'file'].includes(x.type))

/**
 * POP-EDIT-001: Ctrl/Cmd+Z, Shift+Z (or Ctrl+Y) and Ctrl/Cmd+S in the popup
 * editor. A field that writes to the popup uses the editor's own history; a
 * field that does not (the chat box, a search) keeps the browser's undo.
 * Returns what to call whenever the popup changes.
 */
export function useEditorKeys(keys: {
  undo: () => void
  redo: () => void
  save: () => void
}) {
  const now = useRef(keys)
  useEffect(() => {
    now.current = keys
  })
  const typingIn = useRef<HTMLElement | null>(null)
  const popupFields = useRef(new WeakSet<HTMLElement>())
  useEffect(() => {
    let timer = 0
    const input = (e: Event) => {
      typingIn.current = textField(e.target) ? e.target : null
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        typingIn.current = null
      }, 0)
    }
    const key = (e: KeyboardEvent) => {
      typingIn.current = null
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      const letter = e.key.toLowerCase()
      if (letter === 's' && !e.shiftKey) {
        // The browser's "save this page" is never what he means here.
        e.preventDefault()
        if (e.repeat || document.querySelector('dialog[open]')) return
        // Leaving a field tidies it (adds https); a save from inside it must too.
        const field = document.activeElement
        if (textField(field)) {
          field.blur()
          field.focus({ preventScroll: true })
        }
        window.setTimeout(() => now.current.save(), 0)
        return
      }
      const undo = letter === 'z' && !e.shiftKey
      const redo =
        (letter === 'z' && e.shiftKey) ||
        (letter === 'y' && e.ctrlKey && !e.shiftKey)
      if (!undo && !redo) return
      if (document.querySelector('dialog[open]')) return
      if (textField(e.target) && !popupFields.current.has(e.target)) return
      e.preventDefault()
      if (undo) now.current.undo()
      else now.current.redo()
    }
    document.addEventListener('input', input, true)
    document.addEventListener('keydown', key, true)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('input', input, true)
      document.removeEventListener('keydown', key, true)
    }
  }, [])
  return () => {
    if (typingIn.current) popupFields.current.add(typingIn.current)
  }
}
