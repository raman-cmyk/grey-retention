import type { PopupContent } from './content'
import type { SlotKey } from './slots'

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
