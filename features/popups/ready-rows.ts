import { needFrom } from '@/features/needs/missing'
import type { FitResult } from './fit-check'
import { editorLink } from './editor-link'
import type { ReadyItem } from './ready'
import type { ReadyView } from './ready-model'
import { isPopupStep } from './steps'
import type {
  KlaviyoPopupsAnswer,
  StorePagesAnswer
} from './store-check-actions'

/** The lines of the check before going live, from what GROS found so far. */

export type CheckRow = {
  name: string
  state: 'ok' | 'note' | 'busy'
  detail: string
}

/** The editor's own names for the popup's pages. */
const pageWords: Record<string, string> = {
  hook: 'Offer',
  game: 'Game',
  won: 'Reward',
  ask: 'Questions',
  signup: 'Email',
  phone: 'Phone',
  success: 'last'
}

/** The checklist with what the two screen sizes said. */
export function fittedItems(view: ReadyView, fit: FitResult): ReadyItem[] {
  return view.items.map((item): ReadyItem => {
    if (item.id !== 'fits' || fit === 'checking') return item
    if (fit === 'ok') return { ...item, state: 'ok' }
    if (fit === 'unknown')
      return {
        ...item,
        label: 'Laptop and phone',
        value: 'GROS could not open your popup to measure it',
        state: 'fix'
      }
    const page = fit.steps.find(isPopupStep)
    const sizes = fit.failed
      .map((d) => (d === 'phone' ? 'a phone' : 'a laptop'))
      .join(' or ')
    return {
      ...item,
      label: 'Too many words',
      value: page
        ? `The ${pageWords[page]} page does not fit on ${sizes}`
        : `They do not fit on ${sizes}`,
      state: 'fix',
      fix: {
        label: 'Shorten the words',
        href: editorLink(view.popup.id, {
          part: 'words',
          ...(page ? { page } : {})
        })
      }
    }
  })
}

export type LineState = {
  state: 'ok' | 'bad' | 'quiet' | 'note' | 'busy'
  title: string
  detail: string
  fix: string
  /** The store has it, as far as GROS knows. */
  seen: boolean
}

/**
 * The GROS line, in the registry's words: not there, or not heard from. The
 * store is only heard from while a popup is live, and a line GROS just saw
 * is not quiet. A quiet line is only said; it never stops Go live.
 */
export function lineState(
  view: ReadyView,
  store: StorePagesAnswer | null,
  skipLine: boolean
): LineState {
  const live = view.popup.status === 'published'
  const seen = store?.line === 'found' || !!view.install.seenAt
  const missing = store?.line === 'missing' && !seen
  const need = needFrom('store_line', {
    storeLine: {
      installed: !missing,
      lastSeenAt:
        store?.line !== 'found' && (live || view.others.length > 0)
          ? (view.install.lastSeenAt ?? null)
          : null,
      popupId: view.popup.id
    }
  })
  const base = {
    title: need.label,
    detail: need.detail,
    fix: need.fix?.label ?? 'Show the line',
    seen
  }
  if (store && !missing && seen && need.state === 'needs_you')
    return { ...base, state: 'quiet' }
  if (seen) return { ...base, state: 'ok', detail: 'It is in your store' }
  if (!store)
    return { ...base, state: 'busy', detail: 'Looking for it in your store' }
  if (missing && !skipLine) return { ...base, state: 'bad' }
  return {
    ...base,
    state: 'note',
    detail: missing ? 'You add it after this' : 'GROS could not open your store'
  }
}

/** Several checks in one line: the one still open, or worth knowing, speaks. */
function together(name: string, items: ReadyItem[], ok: string): CheckRow[] {
  if (!items.length || items.some((i) => i.state === 'fix')) return []
  if (items.some((i) => i.state === 'checking'))
    return [{ name, state: 'busy', detail: 'Opening it on both screens' }]
  const note = items.find((i) => i.state === 'note')
  return note
    ? [{ name, state: 'note', detail: note.value }]
    : [{ name, state: 'ok', detail: ok }]
}

/**
 * Everything that needs no fix. Each problem is said once, beside its
 * button, so a line with a problem is not in here.
 */
export function checkRows({
  items,
  store,
  klaviyo,
  line,
  canEdit
}: {
  items: ReadyItem[]
  store: StorePagesAnswer | null
  klaviyo: KlaviyoPopupsAnswer | null
  line: LineState
  canEdit: boolean
}): CheckRow[] {
  const one = (id: ReadyItem['id']) => items.filter((i) => i.id === id)
  const welcome = one('welcome')[0]
  const others = (klaviyo?.forms.length ?? 0) + (store?.tools.length ?? 0)
  const offer = one('offer')
  const groups = one('groups')
  const list = one('list')
  return [
    ...together('Offer', offer, offer[0]?.value ?? ''),
    ...together('Other shoppers', groups, groups[0]?.value ?? ''),
    ...(welcome && !(welcome.action && canEdit)
      ? together('Welcome email', [welcome], welcome.value)
      : []),
    ...together('Sign-ups go to', list, list[0]?.value ?? ''),
    ...together(
      'Laptop and phone',
      items.filter((i) => ['fits', 'photo', 'logo', 'fonts'].includes(i.id)),
      'It fits on both'
    ),
    ...together('Privacy link', one('privacy'), one('privacy')[0]?.value ?? ''),
    ...together('Website', one('shows'), one('shows')[0]?.value ?? ''),
    // Staff look at the popup; the store and Klaviyo are the owner's to open.
    ...(!canEdit
      ? []
      : [
          ...(line.state === 'bad' || line.state === 'quiet'
            ? []
            : [{ name: 'GROS line', state: line.state, detail: line.detail }]),
          ...(!store || !klaviyo
            ? [
                {
                  name: 'Other popups',
                  state: 'busy' as const,
                  detail: 'Looking in your store and Klaviyo'
                }
              ]
            : others
              ? []
              : [otherPopups(store, klaviyo)])
        ])
  ]
}

/** No other popup found: how sure GROS is of it. */
function otherPopups(
  store: StorePagesAnswer,
  klaviyo: KlaviyoPopupsAnswer
): CheckRow {
  const both = store.pages > 0 && klaviyo.read
  return {
    name: 'Other popups',
    state: both ? 'ok' : 'note',
    detail: both
      ? 'Only this one'
      : store.pages
        ? 'None in your store. GROS could not look in Klaviyo'
        : klaviyo.read
          ? 'None in Klaviyo. GROS could not open your store'
          : 'GROS could not look for them'
  }
}
