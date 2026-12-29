import 'server-only'
import { originalPreviewHtml } from '@/features/inbox/original-preview-html'
import { logger } from '@/lib/logger'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import {
  readFlowEmailBody,
  type MessageBody
} from '@/lib/providers/klaviyo/history'
import { patient } from './read'
import type { Message } from './sequence'

/** `cut`: longer than we read, so its end is not shown. `retry`: ask again. */
export type Design =
  { html: string; cut: boolean } | { missing: string; retry?: true }
type Missing = { missing: string; retry?: true }
const noAnswer: Missing = {
  missing: 'Klaviyo did not answer just now.',
  retry: true
}

/** No new try starts after `budgetMs`; after `limitMs` nobody waits for one. */
const budgetMs = 15_000
const limitMs = 25_000
const pauses = [400, 1200]
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

const kindOf = (error: unknown) =>
  error instanceof KlaviyoError ? error.kind : 'unknown'
/** Klaviyo has no such template or message. */
const isGone = (error: unknown) =>
  error instanceof KlaviyoError &&
  error.kind === 'rejected' &&
  (error.details.status === 404 || error.details.status === 410)

/** One read, asked again when Klaviyo did not answer or answered nonsense. */
async function steady<T>(
  read: () => Promise<T>,
  until: number,
  wait: (ms: number) => Promise<void>
): Promise<T> {
  for (let tries = 0; ; tries++) {
    try {
      return await patient(read, until)
    } catch (error) {
      const again = ['unavailable', 'invalid_response'].includes(kindOf(error))
      const pause = pauses[tries]
      if (!again || pause === undefined || Date.now() + pause > until)
        throw error
      await wait(pause)
    }
  }
}

/**
 * An email's own design, made safe to show; or why there is none. It is read
 * by its template first. When that fails or is gone (the flow was edited
 * since we read it), Klaviyo is asked for the template the message has now.
 */
export async function emailDesign(
  client: KlaviyoClient,
  message: Message,
  wait = sleep
): Promise<Design> {
  const read = await emailBody(client, message, wait)
  return 'missing' in read
    ? read
    : { html: originalPreviewHtml(read.html), cut: read.truncated }
}

/** The same as Klaviyo keeps it, to change (FLOW-EDIT-001); never to show. */
export async function emailBody(
  client: KlaviyoClient,
  message: Message,
  wait = sleep
): Promise<MessageBody | Missing> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<Missing>((done) => {
    timer = setTimeout(() => {
      logger.warn('journey.design_read_late', { limitMs })
      done(noAnswer)
    }, limitMs)
  })
  try {
    return await Promise.race([readDesign(client, message, wait), late])
  } finally {
    clearTimeout(timer)
  }
}

async function readDesign(
  client: KlaviyoClient,
  message: Message,
  wait: (ms: number) => Promise<void>
): Promise<MessageBody | Missing> {
  const until = Date.now() + budgetMs
  const { templateId, messageId } = message
  const ways = [
    ...(templateId ? [{ templateId }] : []),
    ...(messageId ? [{ messageId }] : [])
  ]
  const failures: unknown[] = []
  let body: MessageBody | null = null
  for (const by of ways) {
    if (failures.length && Date.now() > until) break
    try {
      body = await steady(() => readFlowEmailBody(client, by), until, wait)
      break
    } catch (error) {
      failures.push(error)
      // The other way would be refused too.
      if (['bad_key', 'missing_scope', 'rate_limited'].includes(kindOf(error)))
        break
    }
  }
  if (failures.length)
    logger.warn('journey.design_read_failed', {
      shown: body !== null,
      hasTemplateId: Boolean(templateId),
      hasMessageId: Boolean(messageId),
      failures: failures
        .map((error) =>
          error instanceof KlaviyoError
            ? `${error.kind} ${error.details.status ?? ''} ${error.details.endpoint}`
            : 'unknown'
        )
        .join(', ')
    })
  if (body?.html.trim()) return body
  if (body)
    return {
      missing: body.text
        ? 'This email is plain text, so it has no design.'
        : 'This email is still empty in Klaviyo.'
    }
  if (!ways.length || failures.every(isGone))
    return { missing: 'This email has no design in Klaviyo yet.' }
  const kinds = failures.map(kindOf)
  if (kinds.includes('missing_scope'))
    return {
      missing:
        'Your Klaviyo key cannot read templates. Give it read access to Templates in Klaviyo.'
    }
  if (kinds.includes('bad_key'))
    return {
      missing: 'Your Klaviyo key no longer works. Reconnect it in Settings.'
    }
  if (kinds.includes('rate_limited'))
    return {
      missing: 'Klaviyo is busy. Try again in a minute.',
      retry: true
    }
  if (kinds.includes('unavailable')) return noAnswer
  return {
    missing:
      'Klaviyo could not give GROS this design. Open the email in Klaviyo.'
  }
}
