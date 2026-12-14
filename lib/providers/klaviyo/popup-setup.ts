/**
 * POP-AUTO-101 (owner decision, 15 Dec 2026): what GROS may make in a
 * store's own Klaviyo account to set a popup up by itself. Pure request
 * builders: the client (`createPopupList`) sends exactly these, so no
 * caller can pass another name or definition. Like every write, nothing is
 * sent while the Klaviyo write lock is on (docs/KLAVIYO_WRITE_LOCK.md).
 *
 * The sign-up list: only when the store has no newsletter or sign-up list
 * (`mainList` in features/popups/autosetup.ts), GROS makes one list with a
 * fixed name, once. Later reads find it by that exact name, so a retry
 * never makes a second one.
 */

export const popupListPath = '/api/lists'

/** The list GROS makes; the name is fixed here, never passed in. */
export const popupSignupListName = 'Popup sign-ups'

/** The create-list request. */
export function popupListBody() {
  return {
    data: {
      type: 'list',
      attributes: { name: popupSignupListName }
    }
  }
}

/** Finds GROS's list by its exact name. */
export const popupListLookup = `/api/lists?filter=${encodeURIComponent(
  `equals(name,"${popupSignupListName}")`
)}&fields[list]=name,opt_in_process`

const listId = /^[A-Za-z0-9_-]{1,64}$/

/** The new or found list's id from a Klaviyo answer, or null. */
export function popupListIdOf(body: unknown): string | null {
  const data = (body as { data?: unknown } | null)?.data
  const first = Array.isArray(data) ? data[0] : data
  const id = (first as { id?: unknown } | undefined)?.id
  const type = (first as { type?: unknown } | undefined)?.type
  return type === 'list' && typeof id === 'string' && listId.test(id)
    ? id
    : null
}
