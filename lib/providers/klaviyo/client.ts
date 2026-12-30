import 'server-only'
import { klaviyoKeyUnlocked, klaviyoWritesUnlocked } from '@/lib/env/server'
import { klaviyoPrivateKeyPattern } from './key-shape'
import {
  savingsSegmentBody,
  savingsSegmentPath,
  suppressSegmentBody,
  suppressionJobPath,
  type SavingsMetrics
} from './savings'
import {
  describedSegmentBody,
  segmentsPath,
  type DescribedSegment
} from './described-segment'
import {
  flowPath,
  popupListBody,
  popupListPath,
  welcomeFlowBody,
  welcomeFlowPath,
  welcomeFlowStatusBody,
  type WelcomeFlowInput
} from './popup-setup'
import {
  journeyFlowBody,
  journeyFlowPath,
  journeyFlowStatusBody,
  journeyFlowStatusPath,
  type JourneyFlowInput
} from './journey-flow'
import {
  endTestBody,
  flowStepBody,
  flowStepPath,
  type FlowStep,
  type StepChange
} from './flow-step'
import { previewSendBody, previewSendPath } from './preview-send'

/**
 * The live Klaviyo client (KLV-001): JSON:API requests to Klaviyo's one
 * host with a private API key, a pinned API revision and typed failures.
 * The key is only ever in a request header: it never appears in an error,
 * a log line or a returned value. Tests and the sample mode give it a
 * recorded transport instead of the network.
 *
 * Writes (PSH-001) go only to the addresses that make or change a draft
 * campaign, its variations, templates and images: nothing this client can
 * call schedules or sends an email (D17: the owner schedules in Klaviyo).
 * And none is made at all while the write lock is on (KLV-LOCK-001, the
 * default): only reads and the read-only report questions go out.
 */

export const klaviyoHost = 'https://a.klaviyo.com'
/** The Klaviyo API revision this client is written against. */
export const klaviyoRevision = '2026-10-15'

export type KlaviyoScope =
  | 'accounts:read'
  | 'sender-config:read'
  | 'campaigns:read'
  | 'catalogs:read'
  | 'events:read'
  | 'flows:read'
  | 'forms:read'
  | 'lists:read'
  | 'metrics:read'
  | 'profiles:read'
  | 'segments:read'
  | 'segments:write'
  | 'campaigns:write'
  | 'templates:read'
  | 'templates:write'
  | 'images:read'
  | 'images:write'
  | 'usage:read'
  | 'subscriptions:write'
  | 'profiles:write'
  | 'forms:write'
  | 'lists:write'
  | 'flows:write'

export type KlaviyoFailureKind =
  /** 401: a wrong, expired or revoked key. */
  | 'bad_key'
  /** 403: the key lacks the scope this endpoint needs. */
  | 'missing_scope'
  /** 429: too many requests; `retryAfterSeconds` says when to come back. */
  | 'rate_limited'
  /** 5xx, a timeout or no network on a read. */
  | 'unavailable'
  /** Any other refusal (400, 404, 409, 410, 422). */
  | 'rejected'
  /** A 2xx answer we cannot read (Klaviyo changed its shape). */
  | 'invalid_response'
  /**
   * KLV-LOCK-001: refused by the write lock before any network call (a
   * write, or anything that is not a read, while Klaviyo is locked).
   */
  | 'write_locked'

export class KlaviyoError extends Error {
  constructor(
    readonly kind: KlaviyoFailureKind,
    readonly details: {
      /** The path we called, without its query (never the key). */
      endpoint: string
      status?: number
      /** Klaviyo's own error code, e.g. permission_denied. */
      code?: string
      /** Where Klaviyo says the request was wrong (a JSON pointer, bounded). */
      pointer?: string
      scope?: KlaviyoScope
      retryAfterSeconds?: number
    }
  ) {
    super(`Klaviyo ${kind} (${details.endpoint})`)
  }
}

/** A recorded or live answer: status, headers and the raw body. */
export type KlaviyoResponse = {
  status: number
  headers: Record<string, string>
  body: string
}
/** Sends one request; the live one uses fetch, tests use recordings. */
export type KlaviyoTransport = (request: {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  url: string
  headers: Record<string, string>
  body?: string
  timeoutMs: number
}) => Promise<KlaviyoResponse>

/** A Klaviyo answer bigger than this is not read (pages are far smaller). */
const maxBodyBytes = 8 * 1024 * 1024

/**
 * KLV-LOCK-001: the write lock, locked by default and owned by the server.
 * While locked, the only requests made at all are an exact `GET` on
 * Klaviyo's own origin and an exact `POST` of one of the read-only report
 * questions below, at exactly its address (no query, no other spelling).
 * Anything else (PATCH, PUT, DELETE, any other POST or method, any other
 * origin) is refused as `write_locked` before any network call: by the
 * client (`send`, `write`, `query`) and again by `fetchTransport` itself.
 * Only the server environment's `KLAVIYO_WRITE_LOCK=unlocked`, exactly,
 * or `only:…` for the flows of the one key it names (FLOW-125), read at
 * each request, releases it: no option, argument or setting a
 * caller passes can. It wins over KLAVIYO_MODE and KLAVIYO_DRAFT_PUSH
 * (docs/KLAVIYO_WRITE_LOCK.md).
 */
export const reportQuestionPaths: readonly string[] = Object.freeze([
  // The campaign report (ONB-103 history, LRN-001 results).
  '/api/campaign-values-reports',
  // The flow report (ONB-103 history).
  '/api/flow-values-reports',
  // A metric's counts (LRN-001's link clicks).
  '/api/metric-aggregates',
  '/api/ksql-ask',
  // A sign-up form's views and sign-ups (POP-001 popups pushed as forms).
  '/api/form-values-reports'
])

/** Klaviyo's origin, exactly (https, its host, the default port, no user). */
function onKlaviyo(url: string) {
  try {
    const u = new URL(url)
    return u.origin === klaviyoHost && !u.username && !u.password
  } catch {
    return false
  }
}

/**
 * What the lock lets through: an exact `GET` on Klaviyo's origin, or an
 * exact `POST` whose address is exactly one of `reportQuestionPaths`.
 */
export function readOnlyRequest(method: string, url: string) {
  if (!onKlaviyo(url)) return false
  if (method === 'GET') return true
  return (
    method === 'POST' &&
    reportQuestionPaths.some((path) => url === `${klaviyoHost}${path}`)
  )
}

/** The path of an address, for an error (never its query or a key). */
const endpointOf = (url: string) => {
  try {
    return new URL(url, klaviyoHost).pathname.slice(0, 200)
  } catch {
    return 'request'
  }
}

/** A path as the address it names (an address given whole stays as given). */
const absolute = (path: string) =>
  /^[a-z][a-z0-9+.-]*:/i.test(path) ? path : `${klaviyoHost}${path}`

/**
 * FLOW-125: all that is open while the lock is released for one key: a
 * flow, its steps, its emails and pictures, and one test email. Everything
 * else (campaigns, popups, lists, segments, people) stays locked for that
 * store too.
 */
const id = '[A-Za-z0-9_-]{1,64}'
const oneKeyWrites: readonly [method: string, address: RegExp][] = [
  ['POST', /^\/api\/(?:flows|templates|images|template-preview-send-jobs)$/],
  ['PATCH', new RegExp(`^/api/(?:flows|flow-actions)/${id}$`)],
  ['DELETE', new RegExp(`^/api/templates/${id}$`)]
]
const flowWrite = (method: string, url: string) =>
  url.startsWith(klaviyoHost) &&
  oneKeyWrites.some(
    ([m, address]) =>
      m === method && address.test(url.slice(klaviyoHost.length))
  )

/** Refuses what the lock does not let through, before any network call. */
function lockGuard(method: string, url: string, apiKey: string) {
  if (
    klaviyoWritesUnlocked() ||
    readOnlyRequest(method, url) ||
    (klaviyoKeyUnlocked(apiKey) && flowWrite(method, url))
  )
    return
  throw new KlaviyoError('write_locked', { endpoint: endpointOf(url) })
}

/** A popup's welcome email needs the lock released for every store. */
function allUnlocked(endpoint: string) {
  if (!klaviyoWritesUnlocked())
    throw new KlaviyoError('write_locked', { endpoint })
}

/** The key a request really carries; empty when it carries none. */
const keyOf = (headers: Record<string, string>) => {
  const sent = Object.entries(headers).filter(
    ([name]) => name.toLowerCase() === 'authorization'
  )
  return sent.length === 1
    ? (/^Klaviyo-API-Key (\S+)$/.exec(sent[0]![1])?.[1] ?? '')
    : ''
}

/**
 * Whether GROS may change a flow in this client's store right now: the
 * lock is released for all, or for its key. Asked before a flow is read for
 * a change; every request is checked again on its own.
 */
export const mayWrite = (client: Pick<KlaviyoClient, 'keyUnlocked'>) =>
  klaviyoWritesUnlocked() || client.keyUnlocked?.() === true

export const fetchTransport: KlaviyoTransport = async (request) => {
  // The lock again, from the request itself: code holding this
  // transport cannot go round the client.
  lockGuard(request.method, request.url, keyOf(request.headers))
  // Klaviyo's own origin only, always: the key goes in the header.
  if (!onKlaviyo(request.url))
    throw new KlaviyoError('invalid_response', { endpoint: 'next link' })
  const response = await fetch(request.url, {
    method: request.method,
    headers: request.headers,
    body: request.body,
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(request.timeoutMs)
  })
  const headers: Record<string, string> = {}
  response.headers.forEach((value, name) => {
    headers[name.toLowerCase()] = value
  })
  const body = await capped(response, maxBodyBytes)
  // Too big to be a Klaviyo page: treated as Klaviyo being unwell.
  return body === null
    ? { status: 502, headers, body: '' }
    : { status: response.status, headers, body }
}

/** The body as text, or null once it passes `limit` bytes (then not read further). */
async function capped(response: Response, limit: number) {
  if (Number(response.headers.get('content-length') ?? 0) > limit) {
    await response.body?.cancel()
    return null
  }
  if (!response.body) return ''
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/** Waits at most this long inside one call for a short rate limit. */
const shortWaitSeconds = 10
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

export type KlaviyoWriteMethod = 'POST' | 'PATCH' | 'DELETE'
const kid = '[A-Za-z0-9_-]{1,64}'
/**
 * The draft writes: a draft campaign, its message's test settings, its
 * variations, templates and images. Never a schedule, a send job, a list,
 * a segment, a profile or a campaign deletion. (The savings segment and
 * its suppression, AUD-HOME-002, are their own methods with fixed bodies.)
 */
const draftWrites: { method: KlaviyoWriteMethod; path: RegExp }[] = [
  { method: 'POST', path: /^\/api\/campaigns\/?$/ },
  { method: 'POST', path: /^\/api\/campaign-messages\/?$/ },
  { method: 'PATCH', path: new RegExp(`^/api/campaign-messages/${kid}/?$`) },
  { method: 'PATCH', path: new RegExp(`^/api/campaign-variations/${kid}/?$`) },
  { method: 'DELETE', path: new RegExp(`^/api/campaign-variations/${kid}/?$`) },
  { method: 'POST', path: /^\/api\/templates\/?$/ },
  { method: 'DELETE', path: new RegExp(`^/api/templates/${kid}/?$`) },
  { method: 'POST', path: /^\/api\/images\/?$/ }
]
export const isDraftWrite = (method: KlaviyoWriteMethod, path: string) =>
  draftWrites.some((w) => w.method === method && w.path.test(path))

/**
 * POP-001, decided by the owner on 7 Dec 2026 ("popup sign-ups only"): the
 * one write beyond drafts, Klaviyo's subscribe job, which adds a visitor who
 * signed up in a GROS popup to the list the owner chose, with the consent
 * the visitor gave. Exactly this path; no other list, profile or
 * subscription endpoint. Like every write it is refused while the lock is on.
 */
export const popupSubscribePath = '/api/profile-subscription-bulk-create-jobs'
export const isPopupSubscribeWrite = (
  method: KlaviyoWriteMethod,
  path: string
) =>
  method === 'POST' &&
  (path === popupSubscribePath || path === `${popupSubscribePath}/`)

/**
 * POP-001, asked by the owner on 7 Dec 2026 ("push the popup on Klaviyo,
 * turn it live from here"): a brand's popup becomes a sign-up form in its
 * own Klaviyo account. Exactly these: create a form (always a draft),
 * replace one form's definition, publish or unpublish one form. Never a
 * delete, never any other form endpoint. Refused while the lock is on.
 */
export const popupFormPaths = Object.freeze({
  create: '/api/forms',
  publish: '/api/form-publish-jobs',
  unpublish: '/api/form-unpublish-jobs'
})
const formIdPattern = /^[A-Za-z0-9]{1,32}$/
export const popupFormPath = (formId: string) => {
  if (!formIdPattern.test(formId)) throw new Error('Not a Klaviyo form id')
  return `/api/forms/${formId}`
}
export const isPopupFormWrite = (method: KlaviyoWriteMethod, path: string) =>
  (method === 'POST' &&
    (path === popupFormPaths.create ||
      path === popupFormPaths.publish ||
      path === popupFormPaths.unpublish)) ||
  (method === 'PATCH' &&
    path.startsWith('/api/forms/') &&
    formIdPattern.test(path.slice('/api/forms/'.length)))

/** Every write the client lets through once the lock is released. */
export const isAllowedWrite = (method: KlaviyoWriteMethod, path: string) =>
  isDraftWrite(method, path) ||
  isPopupSubscribeWrite(method, path) ||
  isPopupFormWrite(method, path)

/**
 * Fields a draft write never carries, anywhere in its body: a message's
 * status, send options and times (D17: only the owner schedules).
 */
const scheduleFields = new Set([
  'status',
  'send_options',
  'send_time',
  'send_times',
  'recipient_percentage',
  'scheduled_at'
])
export function carriesSchedule(body: unknown): boolean {
  if (Array.isArray(body)) return body.some(carriesSchedule)
  if (body && typeof body === 'object')
    return Object.entries(body).some(
      ([k, v]) => scheduleFields.has(k) || carriesSchedule(v)
    )
  return false
}

/**
 * A popup form write carries only what the form endpoints define: a create
 * always says `status: 'draft'` (the only status the client ever sends; a
 * form goes live only through the publish job), and nothing is ever an
 * A/B test or a send.
 */
export function formBodyOk(body: unknown): boolean {
  if (!body || typeof body !== 'object') return false
  const data = (body as { data?: unknown }).data
  if (!data || typeof data !== 'object') return false
  const type = (data as { type?: unknown }).type
  if (type === 'form-publish-job' || type === 'form-unpublish-job') return true
  if (type !== 'form') return false
  const attributes = (data as { attributes?: unknown }).attributes
  if (!attributes || typeof attributes !== 'object') return false
  const status = (attributes as { status?: unknown }).status
  if (status !== undefined && status !== 'draft') return false
  const definition = (attributes as { definition?: unknown }).definition
  return !JSON.stringify(definition ?? {}).includes('"status":"live"')
}

export type KlaviyoClient = {
  /** FLOW-125: whether the write lock is released for this client's key. */
  keyUnlocked?(): boolean
  /** Explicit owner-confirmed future campaign scheduling. Kept separate from
   * generic draft writes so existing callers cannot smuggle in send fields. */
  scheduleMessage?(messageId: string, sendAt: string): Promise<unknown>
  /** Explicitly return one scheduled campaign to draft; cannot cancel permanently or send. */
  revertCampaign?(campaignId: string): Promise<unknown>
  /**
   * AUD-HOME-002: creates GROS's "never engages" segment in the store's own
   * account. The body is built here (`savingsSegmentBody`), never passed in.
   */
  createSavingsSegment?(metrics: SavingsMetrics): Promise<unknown>
  /**
   * AUD-HOME-002: suppresses the current members of one segment, after the
   * owner confirms in GROS. Only a segment id goes in; no profiles or emails.
   */
  suppressSavingsSegment?(segmentId: string): Promise<unknown>
  /**
   * POP-AUTO-101: makes GROS's "Popup sign-ups" list in the store's own
   * account, for a store with no sign-up list. The body is built here
   * (`popupListBody`), never passed in.
   */
  createPopupList?(): Promise<unknown>
  /**
   * POP-AUTO-102: makes the popup's welcome flow as a draft (list trigger,
   * one email with the code). The body is built here (`welcomeFlowBody`).
   */
  createWelcomeFlow?(input: WelcomeFlowInput): Promise<unknown>
  /**
   * FLOW-103: makes one journey flow as a draft (an event trigger, its stop
   * events, waits and draft emails). The body is built here
   * (`journeyFlowBody`), never passed in.
   */
  createJourneyFlow?(input: JourneyFlowInput): Promise<unknown>
  /**
   * FLOW-104: one GROS journey flow's status (Klaviyo sets the flow and all
   * its actions): `live` only on the owner's Turn on, `draft` on Turn off.
   * The body is built here (`journeyFlowStatusBody`).
   */
  setJourneyFlowStatus?(
    flowId: string,
    status: 'live' | 'draft'
  ): Promise<unknown>
  /**
   * FLOW-EDIT-001: changes one step of a flow the store already has, only
   * on the owner's Push. The body is built here from the step as Klaviyo
   * gave it (`flowStepBody`): words, template, wait or on/off, nothing else.
   */
  changeFlowStep?(step: FlowStep, change: StepChange): Promise<unknown>
  /**
   * FLOW-EDIT-001: ends the running test of versions of one step, keeping
   * its main message, right before that message is changed (`endTestBody`).
   */
  endFlowTest?(step: FlowStep, winner: string): Promise<unknown>
  /**
   * FLOW-EDIT-002: one test email of a template to one address, only on the
   * owner's Send to my phone. The body is built here (`previewSendBody`).
   */
  sendTemplatePreview?(templateId: string, to: string): Promise<unknown>
  /**
   * POP-AUTO-102: one GROS welcome flow's status (Klaviyo sets the flow and
   * all its actions): `live` only on the owner's Turn on, `draft` for an
   * older GROS welcome flow in the same click. The body is built here.
   */
  setWelcomeFlowStatus?(
    flowId: string,
    status: 'live' | 'draft'
  ): Promise<unknown>
  /**
   * SEG-DESCRIBE-001: makes one segment from GROS's own typed rules. The
   * body is built here (`describedSegmentBody`), never passed in.
   */
  createDescribedSegment?(input: DescribedSegment): Promise<unknown>
  /** A GET of `path` (with its query) on Klaviyo's host; the parsed body. */
  get(path: string, scope: KlaviyoScope): Promise<unknown>
  /** Follows a `links.next` URL, only on Klaviyo's own host. */
  next(url: string, scope: KlaviyoScope): Promise<unknown>
  /**
   * A change to a draft (`isDraftWrite`) or the popup subscribe job
   * (`isPopupSubscribeWrite`): the parsed body, or null for an empty answer
   * (a deletion). Any other address is refused before it is sent. A write that times out may still have been made: the caller
   * checks before making it again.
   */
  write(
    method: KlaviyoWriteMethod,
    path: string,
    body: Record<string, unknown> | null,
    scope: KlaviyoScope
  ): Promise<unknown>
  /**
   * A report query (Klaviyo's reporting endpoints take a POST with the
   * question in the body; nothing is written): `path` on Klaviyo's host.
   */
  query(path: string, body: unknown, scope: KlaviyoScope): Promise<unknown>
}

/**
 * A client for one key. A short rate limit (Retry-After of 10 s or less)
 * is waited out inside the call, at most twice; anything longer is a
 * `rate_limited` failure for the job to retry later.
 */
export function klaviyoClient(
  apiKey: string,
  options: {
    transport?: KlaviyoTransport
    timeoutMs?: number
    /** Short rate limits waited out inside one call (2 by default). */
    maxWaits?: number
    wait?: (ms: number) => Promise<void>
  } = {}
): KlaviyoClient {
  const transport = options.transport ?? fetchTransport
  const wait = options.wait ?? sleep
  const maxWaits = options.maxWaits ?? 2
  const send = async (
    url: URL,
    scope: KlaviyoScope,
    change?: { method: KlaviyoWriteMethod; body: string | undefined }
  ) => {
    if (url.origin !== klaviyoHost)
      throw new KlaviyoError('invalid_response', { endpoint: 'next link' })
    const method = change?.method ?? 'GET'
    // KLV-LOCK-001: the lock, from the address as sent, before any transport.
    lockGuard(method, url.toString(), apiKey)
    const endpoint = url.pathname
    if (!klaviyoPrivateKeyPattern.test(apiKey))
      throw new KlaviyoError('bad_key', { endpoint })
    for (let tries = 0; ; tries++) {
      let response: KlaviyoResponse
      try {
        response = await transport({
          method,
          url: url.toString(),
          headers: {
            authorization: `Klaviyo-API-Key ${apiKey}`,
            revision: klaviyoRevision,
            accept: 'application/vnd.api+json',
            ...(change?.body !== undefined
              ? { 'content-type': 'application/vnd.api+json' }
              : {})
          },
          ...(change?.body !== undefined ? { body: change.body } : {}),
          timeoutMs: options.timeoutMs ?? 10_000
        })
      } catch (error) {
        // The transport's own lock says so; anything else is Klaviyo unwell.
        if (error instanceof KlaviyoError && error.kind === 'write_locked')
          throw error
        throw new KlaviyoError('unavailable', { endpoint })
      }
      if (response.status >= 200 && response.status < 300) {
        // A deletion answers 204 with no body.
        if (change && (response.status === 204 || response.body.trim() === ''))
          return null
        try {
          return JSON.parse(response.body) as unknown
        } catch {
          throw new KlaviyoError('invalid_response', {
            endpoint,
            status: response.status
          })
        }
      }
      const { code, pointer } = errorOf(response.body)
      const status = response.status
      if (status === 401)
        throw new KlaviyoError('bad_key', { endpoint, status, code })
      if (status === 403)
        throw new KlaviyoError('missing_scope', {
          endpoint,
          status,
          code,
          scope
        })
      if (status === 429) {
        const given = Number.parseInt(response.headers['retry-after'] ?? '', 10)
        const retryAfterSeconds =
          Number.isFinite(given) && given >= 0 ? Math.max(1, given) : 60
        if (retryAfterSeconds <= shortWaitSeconds && tries < maxWaits) {
          // A little margin, so the retry lands after the window resets.
          await wait(retryAfterSeconds * 1000 + 250)
          continue
        }
        throw new KlaviyoError('rate_limited', {
          endpoint,
          status,
          code,
          retryAfterSeconds
        })
      }
      if (status >= 500)
        throw new KlaviyoError('unavailable', { endpoint, status, code })
      throw new KlaviyoError('rejected', { endpoint, status, code, pointer })
    }
  }
  return {
    keyUnlocked: () => klaviyoKeyUnlocked(apiKey),
    revertCampaign: async (campaignId) => {
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(campaignId))
        throw new KlaviyoError('rejected', {
          endpoint: '/api/campaign-send-jobs'
        })
      return send(
        new URL(`/api/campaign-send-jobs/${campaignId}`, klaviyoHost),
        'campaigns:write',
        {
          method: 'PATCH',
          body: JSON.stringify({
            data: {
              type: 'campaign-send-job',
              id: campaignId,
              attributes: { action: 'revert' }
            }
          })
        }
      )
    },
    scheduleMessage: async (messageId, sendAt) => {
      if (
        !/^[A-Za-z0-9_-]{1,64}$/.test(messageId) ||
        !/^\d{4}-\d{2}-\d{2}T/.test(sendAt) ||
        !Number.isFinite(Date.parse(sendAt)) ||
        Date.parse(sendAt) <= Date.now() + 60000
      )
        throw new KlaviyoError('rejected', {
          endpoint: '/api/campaign-message-schedule'
        })
      const url = new URL('/api/campaign-message-schedule', klaviyoHost)
      return send(url, 'campaigns:write', {
        method: 'POST',
        body: JSON.stringify({
          data: {
            type: 'campaign-message-schedule',
            attributes: {
              send_time: new Date(sendAt).toISOString(),
              strategy: 'static'
            },
            relationships: {
              'campaign-message': {
                data: { type: 'campaign-message', id: messageId }
              }
            }
          }
        })
      })
    },
    createSavingsSegment: async (metrics) => {
      let body: string
      try {
        body = JSON.stringify(savingsSegmentBody(metrics))
      } catch {
        throw new KlaviyoError('rejected', { endpoint: savingsSegmentPath })
      }
      return send(new URL(savingsSegmentPath, klaviyoHost), 'segments:write', {
        method: 'POST',
        body
      })
    },
    suppressSavingsSegment: async (segmentId) => {
      let body: string
      try {
        body = JSON.stringify(suppressSegmentBody(segmentId))
      } catch {
        throw new KlaviyoError('rejected', { endpoint: suppressionJobPath })
      }
      return send(new URL(suppressionJobPath, klaviyoHost), 'profiles:write', {
        method: 'POST',
        body
      })
    },
    createDescribedSegment: async (input) => {
      let body: string
      try {
        body = JSON.stringify(describedSegmentBody(input))
      } catch {
        throw new KlaviyoError('rejected', { endpoint: segmentsPath })
      }
      return send(new URL(segmentsPath, klaviyoHost), 'segments:write', {
        method: 'POST',
        body
      })
    },
    createPopupList: async () =>
      send(new URL(popupListPath, klaviyoHost), 'lists:write', {
        method: 'POST',
        body: JSON.stringify(popupListBody())
      }),
    createWelcomeFlow: async (input) => {
      allUnlocked(welcomeFlowPath)
      let body: string
      try {
        body = JSON.stringify(welcomeFlowBody(input))
      } catch {
        throw new KlaviyoError('rejected', { endpoint: welcomeFlowPath })
      }
      return send(new URL(welcomeFlowPath, klaviyoHost), 'flows:write', {
        method: 'POST',
        body
      })
    },
    createJourneyFlow: async (input) => {
      let body: string
      try {
        body = JSON.stringify(journeyFlowBody(input))
      } catch {
        throw new KlaviyoError('rejected', { endpoint: journeyFlowPath })
      }
      return send(new URL(journeyFlowPath, klaviyoHost), 'flows:write', {
        method: 'POST',
        body
      })
    },
    setJourneyFlowStatus: async (flowId, status) => {
      let body: string
      let path: string
      try {
        body = JSON.stringify(journeyFlowStatusBody(flowId, status))
        path = journeyFlowStatusPath(flowId)
      } catch {
        throw new KlaviyoError('rejected', { endpoint: journeyFlowPath })
      }
      return send(new URL(path, klaviyoHost), 'flows:write', {
        method: 'PATCH',
        body
      })
    },
    changeFlowStep: async (step, change) => {
      let body: string
      try {
        body = JSON.stringify(flowStepBody(step, change))
      } catch {
        throw new KlaviyoError('rejected', { endpoint: '/api/flow-actions' })
      }
      return send(new URL(flowStepPath(step.id), klaviyoHost), 'flows:write', {
        method: 'PATCH',
        body
      })
    },
    endFlowTest: async (step, winner) => {
      let body: string
      try {
        body = JSON.stringify(endTestBody(step, winner))
      } catch {
        throw new KlaviyoError('rejected', { endpoint: '/api/flow-actions' })
      }
      return send(new URL(flowStepPath(step.id), klaviyoHost), 'flows:write', {
        method: 'PATCH',
        body
      })
    },
    sendTemplatePreview: async (templateId, to) => {
      let body: string
      try {
        body = JSON.stringify(previewSendBody(templateId, to))
      } catch {
        throw new KlaviyoError('rejected', { endpoint: previewSendPath })
      }
      return send(new URL(previewSendPath, klaviyoHost), 'templates:write', {
        method: 'POST',
        body
      })
    },
    setWelcomeFlowStatus: async (flowId, status) => {
      allUnlocked(welcomeFlowPath)
      let body: string
      let path: string
      try {
        body = JSON.stringify(welcomeFlowStatusBody(flowId, status))
        path = flowPath(flowId)
      } catch {
        throw new KlaviyoError('rejected', { endpoint: '/api/flows' })
      }
      return send(new URL(path, klaviyoHost), 'flows:write', {
        method: 'PATCH',
        body
      })
    },
    get: (path, scope) => send(new URL(path, klaviyoHost), scope),
    next: async (url, scope) => {
      let parsed: URL
      try {
        parsed = new URL(url)
      } catch {
        throw new KlaviyoError('invalid_response', { endpoint: 'next link' })
      }
      return send(parsed, scope)
    },
    write: async (method, path, body, scope) => {
      // The lock first: while locked, nothing is written at all.
      lockGuard(method, absolute(path), apiKey)
      const url = new URL(path, klaviyoHost)
      if (
        url.origin !== klaviyoHost ||
        url.search !== '' ||
        !isAllowedWrite(method, url.pathname) ||
        (method === 'DELETE') !== (body === null) ||
        (!isPopupFormWrite(method, url.pathname) && carriesSchedule(body)) ||
        (isPopupFormWrite(method, url.pathname) && !formBodyOk(body))
      )
        throw new KlaviyoError('rejected', { endpoint: url.pathname })
      return send(url, scope, {
        method,
        body: body === null ? undefined : JSON.stringify(body)
      })
    },
    query: async (path, body, scope) => {
      // Only Klaviyo's report questions, at exactly their addresses (drafts
      // are changed by write).
      if (!reportQuestionPaths.includes(path))
        throw new KlaviyoError('rejected', { endpoint: endpointOf(path) })
      const url = new URL(path, klaviyoHost)
      if (body === undefined || body === null)
        throw new KlaviyoError('rejected', { endpoint: url.pathname })
      return send(url, scope, {
        method: 'POST',
        body: JSON.stringify(body)
      })
    }
  }
}

/** Klaviyo's own error code and the place it names, from a JSON:API error body. */
function errorOf(body: string) {
  try {
    const first = (
      JSON.parse(body) as {
        errors?: { code?: unknown; source?: { pointer?: unknown } }[]
      }
    ).errors?.[0]
    const code = first?.code
    const pointer = first?.source?.pointer
    return {
      code:
        typeof code === 'string' && /^[a-z_]{1,60}$/.test(code)
          ? code
          : undefined,
      pointer:
        typeof pointer === 'string' && /^\/[A-Za-z0-9_/-]{0,120}$/.test(pointer)
          ? pointer
          : undefined
    }
  } catch {
    return { code: undefined, pointer: undefined }
  }
}
