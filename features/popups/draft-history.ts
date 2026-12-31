import type { PopupContent } from './content'
import type { PopupDraft } from './draft-recovery'

/**
 * POP-EDIT-001: what is on screen in the popup editor, what is saved, and
 * every step in between. One history for every change, wherever it is made.
 */

type Plain = Record<string, unknown>
const plain = (x: unknown): x is Plain =>
  !!x && typeof x === 'object' && !Array.isArray(x)

/** Every place where two values differ; a missing key equals `undefined`. */
export function changedPaths(a: unknown, b: unknown, at = ''): string[] {
  if (Object.is(a, b)) return []
  const inside =
    (plain(a) && plain(b)) ||
    (Array.isArray(a) && Array.isArray(b) && a.length === b.length)
  if (!inside) return [at]
  const one = a as Plain
  const two = b as Plain
  return [...new Set([...Object.keys(one), ...Object.keys(two)])].flatMap(
    (key) => changedPaths(one[key], two[key], at ? `${at}.${key}` : key)
  )
}
export const same = (a: unknown, b: unknown) => changedPaths(a, b).length === 0

const valueAt = (from: unknown, path: string) =>
  path
    .split('.')
    .reduce<unknown>((x, key) => (x as Plain | undefined)?.[key], from)

/** Typing in one field this soon after the last letter is one step. */
export const typingMs = 1200
const maxSteps = 100

export type DraftState = {
  draft: PopupDraft
  saved: PopupDraft
  /** The saved version the draft was made from. */
  revision: number
  /** GROS filled a blank by itself; it joins the next save. */
  prefilled: boolean
  /** The draft came back from this tab's backup. */
  recovered: boolean
  past: PopupDraft[]
  future: PopupDraft[]
  last: { fields: string; at: number } | null
}

export type DraftAction =
  | { type: 'change'; next: Partial<PopupDraft>; at: number }
  | { type: 'undo' }
  | { type: 'redo' }
  /** The server confirmed `draft` as `revision`; newer typing stays. */
  | { type: 'saved'; draft: PopupDraft; revision: number }
  /** Starts again from a saved version, with this tab's backup when given. */
  | {
      type: 'load'
      saved: PopupDraft
      revision: number
      prefilled: boolean
      backup?: PopupDraft | null
    }
  /** Keeps the draft, on top of a newer saved version. */
  | { type: 'rebase'; saved: PopupDraft; revision: number }

export function startDraft(
  saved: PopupDraft,
  revision: number,
  prefilled: boolean,
  backup?: PopupDraft | null
): DraftState {
  return {
    draft: backup ?? saved,
    saved,
    revision,
    prefilled,
    recovered: !!backup && !same(backup, saved),
    past: [],
    future: [],
    last: null
  }
}

export function draftReducer(
  state: DraftState,
  action: DraftAction
): DraftState {
  switch (action.type) {
    case 'change': {
      const draft = { ...state.draft, ...action.next }
      const paths = changedPaths(state.draft, draft)
      if (!paths.length) return state
      // Where a value came from changes with its first letter only.
      const fields = paths
        .filter((p) => !p.startsWith('content.sources'))
        .join('|')
      const typed =
        !!fields &&
        fields
          .split('|')
          .every((p) => ['string', 'number'].includes(typeof valueAt(draft, p)))
      const going =
        typed &&
        state.last?.fields === fields &&
        action.at - state.last.at < typingMs
      const before = state.past.at(-1)
      // Typed back to where it began: no step at all.
      if (going && before && same(before, draft))
        return {
          ...state,
          draft,
          past: state.past.slice(0, -1),
          future: [],
          last: null
        }
      return {
        ...state,
        draft,
        past: going
          ? state.past
          : [...state.past.slice(1 - maxSteps), state.draft],
        future: [],
        last: { fields, at: action.at }
      }
    }
    case 'undo': {
      const draft = state.past.at(-1)
      if (!draft) return state
      return {
        ...state,
        draft,
        past: state.past.slice(0, -1),
        future: [state.draft, ...state.future],
        last: null
      }
    }
    case 'redo': {
      const [draft, ...future] = state.future
      if (!draft) return state
      return {
        ...state,
        draft,
        past: [...state.past, state.draft],
        future,
        last: null
      }
    }
    case 'saved':
      return {
        ...state,
        saved: action.draft,
        revision: action.revision,
        prefilled: false,
        recovered: false,
        last: null
      }
    case 'load':
      return startDraft(
        action.saved,
        action.revision,
        action.prefilled,
        action.backup
      )
    case 'rebase':
      return { ...state, saved: action.saved, revision: action.revision }
  }
}

function merge(before: unknown, after: unknown, latest: unknown): unknown {
  if (same(before, after)) return latest
  if (same(before, latest)) return after
  if (!plain(before) || !plain(after) || !plain(latest)) return latest
  const out: Plain = {}
  for (const key of new Set([...Object.keys(latest), ...Object.keys(after)])) {
    const value = merge(before[key], after[key], latest[key])
    if (value !== undefined) out[key] = value
  }
  return out
}

/**
 * GROS's edit put on top of what the owner changed while GROS worked; where
 * both changed the same thing the owner's stays. Null when the edit no longer
 * fits: its words were checked against an offer that is not there now.
 */
export function mergeEdit(
  before: PopupContent,
  after: PopupContent,
  latest: PopupContent
): PopupContent | null {
  if (!same(before.offer, latest.offer) || !same(before.groups, latest.groups))
    return null
  const merged = merge(before, after, latest) as PopupContent
  return same(merged, latest) && !same(before, after) ? null : merged
}
