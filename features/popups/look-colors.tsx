'use client'

import { useState } from 'react'
import type { PopupContent } from './content'
import { colorFixes, usedColors } from './look-checks'
import type { PopupEditorView } from './page-model'
import { normalHex, type ColorSlot } from './slots'
import styles from './panel-look.module.css'

const names: Record<ColorSlot, string> = {
  primary: 'Main color',
  onPrimary: 'Text on main color',
  surface: 'Background',
  text: 'Text',
  muted: 'Small text'
}

/** POP-EDIT-001: the popup's colours: a swatch or the exact code. */
export function Colors({
  content,
  template,
  disabled,
  setColor
}: {
  content: PopupContent
  template: PopupEditorView['template']['compiled']
  disabled: boolean
  setColor: (slot: ColorSlot, value: string) => void
}) {
  const slots = usedColors(template)
  const fixes = colorFixes(content.values, slots)
  return (
    <section className={styles.part} aria-label="Colors">
      <h3>Colors</h3>
      <ul className={styles.colors}>
        {slots.map((slot) => {
          const better = fixes[slot]
          return (
            <li key={slot} data-popup-field={slot}>
              <input
                type="color"
                aria-label={names[slot]}
                value={content.values[slot]}
                disabled={disabled}
                onChange={(e) => setColor(slot, e.target.value)}
              />
              <span>
                {names[slot]}
                {better ? (
                  <small>
                    Hard to read
                    {disabled ? null : (
                      <button
                        type="button"
                        aria-label={`Fix ${names[slot].toLowerCase()}`}
                        onClick={() => setColor(slot, better)}
                      >
                        Fix
                      </button>
                    )}
                  </small>
                ) : null}
              </span>
              <HexField
                key={content.values[slot]}
                label={`${names[slot]} code`}
                value={content.values[slot]}
                disabled={disabled}
                onChange={(value) => setColor(slot, value)}
              />
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** "#1a2b3c": used when it is a colour, put back when it is not. */
function HexField({
  label,
  value,
  disabled,
  onChange
}: {
  label: string
  value: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  const [typed, setTyped] = useState(value)
  const use = () => {
    const color = normalHex(typed.startsWith('#') ? typed : `#${typed.trim()}`)
    if (color && color !== value) onChange(color)
    else setTyped(value)
  }
  return (
    <input
      type="text"
      aria-label={label}
      spellCheck={false}
      maxLength={7}
      value={typed}
      disabled={disabled}
      onChange={(e) => setTyped(e.target.value)}
      onBlur={use}
      onKeyDown={(e) => {
        if (e.key === 'Enter') use()
      }}
    />
  )
}
