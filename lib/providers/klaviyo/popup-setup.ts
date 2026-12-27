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

/*
 * POP-AUTO-102 (owner decision 2, 15 Dec 2026): the welcome email. When a
 * popup sends its code by email and no Klaviyo flow is triggered by the
 * popup's list, GROS makes one flow in the store's account: triggered by
 * that list, one email that sends the code. Klaviyo makes every new flow as
 * a draft, so nothing is sent until the owner turns it on with one click
 * (`welcomeFlowStatusBody`, only for a flow GROS made). GROS never switches
 * a flow live by itself.
 */

const kid = /^[A-Za-z0-9_-]{1,64}$/

/** The flows a list triggers (`flows:read`, `lists:read`). */
export const flowsTriggeredPath = (listId: string) => {
  if (!kid.test(listId)) throw new Error('Not a Klaviyo list id')
  return `/api/lists/${listId}/flow-triggers?fields[flow]=name,status,archived,trigger_type`
}

export type TriggeredFlow = {
  id: string
  name: string
  status: 'live' | 'manual' | 'draft' | 'other'
  archived: boolean
}

/** The flows in a flow-triggers answer; records of another shape are skipped. */
export function triggeredFlowsOf(body: unknown): TriggeredFlow[] {
  const data = (body as { data?: unknown } | null)?.data
  if (!Array.isArray(data)) return []
  return data.flatMap((raw) => {
    const r = raw as {
      type?: unknown
      id?: unknown
      attributes?: { name?: unknown; status?: unknown; archived?: unknown }
    }
    if (r?.type !== 'flow' || typeof r.id !== 'string' || !kid.test(r.id))
      return []
    const status = String(r.attributes?.status ?? '').toLowerCase()
    return [
      {
        id: r.id,
        name: String(r.attributes?.name ?? '').slice(0, 120),
        status:
          status === 'live' || status === 'manual' || status === 'draft'
            ? status
            : 'other',
        archived: r.attributes?.archived === true
      }
    ]
  })
}

export const welcomeFlowPath = '/api/flows'
export const flowPath = (flowId: string) => {
  if (!kid.test(flowId)) throw new Error('Not a Klaviyo flow id')
  return `/api/flows/${flowId}`
}

export type WelcomeFlowInput = {
  listId: string
  templateId: string
  /** The approved code the email sends, e.g. WELCOME20. */
  code: string
  /** What it gives, inside a sentence: "15% off", "free lip balm". */
  offer: string
  /** The account's default sender (Klaviyo's own), when it has one. */
  fromEmail?: string | null
  fromLabel?: string | null
}

/** The flow's fixed name: GROS's, the code, so the owner recognises it. */
export const welcomeFlowName = (code: string) =>
  `GROS · Popup welcome (${code})`

const email = /^[^\s@<>"]{1,64}@[^\s@<>"]{1,190}\.[A-Za-z]{2,24}$/

/**
 * The create-flow request (Klaviyo's Create Flow, revision 2026-10-15:
 * `name`, `definition.triggers` with one list trigger, `actions`,
 * `entry_action_id`). The flow and its one email are drafts: Klaviyo makes
 * every new flow a draft, and nothing is sent until the owner's one click
 * (`welcomeFlowStatusBody`, which sets the flow and all its actions live).
 * The sender is the account's own default when Klaviyo gives one.
 */
export function welcomeFlowBody(input: WelcomeFlowInput) {
  if (
    !kid.test(input.listId) ||
    !kid.test(input.templateId) ||
    !/^[A-Za-z0-9_-]{3,40}$/.test(input.code) ||
    !/^[^<>{}"\r\n]{2,30}$/.test(input.offer) ||
    (input.fromEmail != null && !email.test(input.fromEmail)) ||
    (input.fromLabel != null &&
      (input.fromLabel.length > 100 || /[<>\r\n]/.test(input.fromLabel)))
  )
    throw new Error('Not a welcome flow')
  return {
    data: {
      type: 'flow',
      attributes: {
        name: welcomeFlowName(input.code),
        definition: {
          triggers: [{ type: 'list', id: input.listId }],
          actions: [
            {
              temporary_id: 'gros-send-code',
              type: 'send-email',
              links: { next: null },
              data: {
                message: {
                  name: 'Your code',
                  ...(input.fromEmail ? { from_email: input.fromEmail } : {}),
                  ...(input.fromLabel ? { from_label: input.fromLabel } : {}),
                  // The visitor's own offer, set with the sign-up
                  // (POP-OFFER-202); the new visitor's when there is none.
                  subject_line: `Your {{ person|lookup:'GROS offer'|default:"${input.offer}" }} is here`,
                  preview_text: 'Thanks for joining',
                  template_id: input.templateId,
                  smart_sending_enabled: false,
                  transactional: false
                },
                status: 'draft'
              }
            }
          ],
          entry_action_id: 'gros-send-code'
        }
      }
    }
  }
}

/**
 * Klaviyo's Update Flow Status (sets the flow and all its actions): `live`
 * only on the owner's Turn on, and `draft` for an older GROS welcome flow
 * that sends an earlier code, in the same click. Only for flows GROS made.
 */
export function welcomeFlowStatusBody(
  flowId: string,
  status: 'live' | 'draft'
) {
  if (!kid.test(flowId) || (status !== 'live' && status !== 'draft'))
    throw new Error('Not a Klaviyo flow status')
  return { data: { type: 'flow', id: flowId, attributes: { status } } }
}

/** The account's default sender, from Get Accounts (`accounts:read`). */
export const accountSenderPath =
  '/api/accounts?fields[account]=contact_information'

export function accountSenderOf(body: unknown): {
  fromEmail: string | null
  fromLabel: string | null
} {
  const first = (body as { data?: unknown[] } | null)?.data?.[0] as
    | { attributes?: { contact_information?: Record<string, unknown> } }
    | undefined
  const info = first?.attributes?.contact_information ?? {}
  const e =
    typeof info.default_sender_email === 'string'
      ? info.default_sender_email
      : ''
  const l =
    typeof info.default_sender_name === 'string' ? info.default_sender_name : ''
  return {
    fromEmail: email.test(e) ? e : null,
    fromLabel: l && l.length <= 100 && !/[<>\r\n]/.test(l) ? l : null
  }
}

/** The new flow's id from Klaviyo's answer, or null. */
export function flowIdOf(body: unknown): string | null {
  const data = (body as { data?: { type?: unknown; id?: unknown } } | null)
    ?.data
  return data?.type === 'flow' &&
    typeof data.id === 'string' &&
    kid.test(data.id)
    ? data.id
    : null
}
