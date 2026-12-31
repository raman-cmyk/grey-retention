import type { PopupContent } from './content'
import type { PopupEditorView } from './page-model'
import type { PopupStep } from './steps'
import type { EditorSectionProps } from './ui-field'
import type { Visitor } from './visitors'

/** POP-EDIT-001: the parts of the editor's right column. */
export type EditorTab =
  'results' | 'chat' | 'words' | 'offer' | 'look' | 'rules'

/**
 * What every part gets. `content`, `change` and `setValue` work on the
 * version of the popup in view (one visitor's headline can differ);
 * `draft` and `changeDraft` on the whole popup.
 */
export type PanelProps = EditorSectionProps & {
  view: PopupEditorView
  draft: PopupContent
  changeDraft: (next: PopupContent) => void
  /** The page the preview shows, and every page the popup has. */
  step: 'teaser' | PopupStep
  steps: { id: 'teaser' | PopupStep; label: string }[]
  goToStep: (step: 'teaser' | PopupStep) => void
  visitor: Visitor | null
}
