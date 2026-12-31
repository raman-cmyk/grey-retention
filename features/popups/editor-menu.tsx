'use client'

import { useEffect, useRef, useState } from 'react'
import { Ellipsis } from 'lucide-react'
import shell from './editor-shell.module.css'
import studio from './studio.module.css'

/** The "…" menu of the popup editor: what he rarely needs. */
export function EditorMenu({
  items,
  disabled
}: {
  items: { label: string; run: () => void }[]
  disabled: boolean
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    // A press inside the preview's frame never reaches this page.
    const left = () => setOpen(false)
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      trigger.current?.focus()
    }
    document.addEventListener('mousedown', away)
    document.addEventListener('focusin', away)
    document.addEventListener('keydown', key)
    window.addEventListener('blur', left)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('focusin', away)
      document.removeEventListener('keydown', key)
      window.removeEventListener('blur', left)
    }
  }, [open])
  return (
    <div ref={box} className={shell.menu}>
      <button
        ref={trigger}
        type="button"
        aria-label="More actions"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className={studio.round}
      >
        <Ellipsis size={20} aria-hidden="true" />
      </button>
      {open ? (
        <ul>
          {items.map((item) => (
            <li key={item.label}>
              <button
                type="button"
                onClick={() => {
                  setOpen(false)
                  item.run()
                }}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
