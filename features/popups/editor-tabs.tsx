'use client'

import type { KeyboardEvent } from 'react'
import { partLabels } from './editor-parts'
import type { EditorTab } from './panel'
import shell from './editor-shell.module.css'

/** POP-EDIT-001: the parts of the editor's right column. */
export function EditorTabs({
  tabs,
  open,
  needsFix,
  onOpen
}: {
  tabs: readonly EditorTab[]
  open: EditorTab
  /** Parts with something to fix before going live. */
  needsFix: ReadonlySet<EditorTab>
  onOpen: (tab: EditorTab) => void
}) {
  const move = (e: KeyboardEvent) => {
    const at = tabs.indexOf(open)
    const to = {
      ArrowRight: (at + 1) % tabs.length,
      ArrowLeft: (at - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1
    }[e.key]
    if (to === undefined) return
    e.preventDefault()
    onOpen(tabs[to]!)
    document.getElementById(`popup-part-${tabs[to]}`)?.focus()
  }
  return (
    <div
      className={shell.tabs}
      role="tablist"
      aria-label="Parts of the editor"
      onKeyDown={move}
    >
      {tabs.map((tab) => (
        <button
          key={tab}
          type="button"
          role="tab"
          id={`popup-part-${tab}`}
          aria-selected={open === tab}
          aria-controls="popup-part"
          tabIndex={open === tab ? 0 : -1}
          onClick={() => onOpen(tab)}
        >
          {partLabels[tab]}
          {needsFix.has(tab) ? <i role="img" aria-label="Needs a fix" /> : null}
        </button>
      ))}
    </div>
  )
}
