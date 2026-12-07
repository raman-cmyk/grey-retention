'use client'

import { useId } from 'react'
import { Field } from '@/components/gros/input'
import type { PopupContent } from './content'
import { slotLabels, textLimits, type SlotKey, type TextSlot } from './slots'

/**
 * POP-001: what every section of the owner's editor gets: the content, the
 * ways to change it, where each value came from, and whether it is read
 * only (staff, or an archived popup).
 */
export type EditorSectionProps = {
  content: PopupContent
  change: (next: PopupContent) => void
  setValue: (slot: SlotKey, value: string) => void
  /** Where a value came from, in the owner's words ("Your brand colours"). */
  source: (slot: SlotKey) => string
  readOnly: boolean
}

/**
 * A field for one slot with a small caption under it saying where the
 * value came from (never a badge). The caption describes the field for
 * screen readers too.
 */
export function SourcedField({
  slot,
  content,
  setValue,
  source,
  readOnly,
  label,
  maxLength,
  placeholder
}: EditorSectionProps & {
  slot: SlotKey
  label?: string
  maxLength?: number
  placeholder?: string
}) {
  const id = useId()
  return (
    <div className="flex flex-col gap-[var(--space-1)]">
      <Field
        id={id}
        label={label ?? slotLabels[slot]}
        value={content.values[slot]}
        maxLength={maxLength ?? textLimits[slot as TextSlot]}
        placeholder={placeholder}
        disabled={readOnly}
        aria-describedby={`${id}-source`}
        onChange={(e) => setValue(slot, e.target.value)}
      />
      <p id={`${id}-source`} className="type-caption text-[var(--stone)]">
        {source(slot)}
      </p>
    </div>
  )
}
