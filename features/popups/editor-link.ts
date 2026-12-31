import type { Route } from 'next'
import type { EditorTab } from './panel'
import { isPopupStep, type PopupStep } from './steps'

/** POP-EDIT-001: the part of the editor a link opens, down to the field. */
export type EditorOpen = {
  part: EditorTab
  /** A `data-popup-field` name: the editor puts the cursor there. */
  field?: string
  /** The popup page the preview shows. */
  page?: PopupStep
}

const parts: readonly EditorTab[] = [
  'results',
  'chat',
  'words',
  'offer',
  'look',
  'rules'
]

/** The address that opens the editor on exactly the thing to change. */
export function editorLink(popupId: string, open?: EditorOpen): Route {
  const query = open
    ? new URLSearchParams({
        part: open.part,
        ...(open.field ? { field: open.field } : {}),
        ...(open.page ? { page: open.page } : {})
      })
    : null
  return `/popups/${popupId}${query ? `?${query}` : ''}` as Route
}

/** Reads such an address; anything unknown opens the editor as usual. */
export function editorOpen(
  query: Record<string, string | string[] | undefined>
): EditorOpen | null {
  const part = parts.find((p) => p === query.part)
  if (!part) return null
  const { field, page } = query
  return {
    part,
    ...(typeof field === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(field)
      ? { field }
      : {}),
    ...(typeof page === 'string' && isPopupStep(page) ? { page } : {})
  }
}
