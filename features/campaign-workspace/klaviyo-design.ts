import { previewFooterTags } from '@/features/blocks/klaviyo-tags'
import { originalPreviewHtml } from '@/features/inbox/original-preview-html'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import {
  readMessageBodies,
  readMessageContent
} from '@/lib/providers/klaviyo/history'

/** What the campaign window shows for an email that lives in Klaviyo. */
export type KlaviyoDesign =
  | { state: 'ready'; html: string }
  /** Klaviyo has no email to show (deleted, or not an email). */
  | { state: 'none' }
  | {
      state: 'failed'
      reason: 'not_connected' | 'no_access' | 'busy' | 'unavailable'
    }

/** Klaviyo's `{{ first_name|default:'friend' }}` shows "friend". */
const fallback = /\|\s*default\s*:\s*(?:'([^']{0,160})'|"([^"]{0,160})")/

/**
 * Klaviyo's copy of an email as one reader could have got it: footer tags
 * become their labels, a personal tag its fallback, an if/else its first
 * part. No tag is left for the owner to read.
 */
export function withoutTags(html: string) {
  return previewFooterTags(html, null)
    .replace(
      /\{%\s*(?:else|elif|elsif)\b[^%]{0,400}%\}(?:(?!\{%\s*(?:if|for|endif|endfor)\b)[\s\S])*(?=\{%\s*endif\s*%\})/g,
      ''
    )
    .replace(/\{\{([^{}]{0,600})\}\}/g, (_, tag: string) => {
      const found = fallback.exec(tag)
      return (found?.[1] ?? found?.[2] ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
    })
    .replace(/\{%[^{}]{0,600}%\}/g, '')
}

/**
 * The design of one campaign message, read from the workspace's own Klaviyo
 * account (two GETs, never a write) and made safe for a sandboxed frame.
 * Nothing is stored. Never throws for an answer Klaviyo gave.
 */
export async function readKlaviyoDesign(
  client: KlaviyoClient,
  messageId: string
): Promise<KlaviyoDesign> {
  try {
    const content = await readMessageContent(client, messageId)
    const read = await readMessageBodies(
      client,
      [
        {
          id: messageId,
          templateId: content.templateId,
          channel: content.channel
        }
      ],
      () => true
    )
    const html = read.records[0]?.html
    if (html?.trim())
      return { state: 'ready', html: originalPreviewHtml(withoutTags(html)) }
    if (read.scopeMissing) return { state: 'failed', reason: 'no_access' }
    if (read.records.length || read.gone || read.noTemplate)
      return { state: 'none' }
    return { state: 'failed', reason: 'unavailable' }
  } catch (error) {
    if (!(error instanceof KlaviyoError)) throw error
    if (error.kind === 'bad_key' || error.kind === 'missing_scope')
      return { state: 'failed', reason: 'no_access' }
    if (error.kind === 'rate_limited')
      return { state: 'failed', reason: 'busy' }
    if (
      error.kind === 'rejected' &&
      (error.details.status === 404 || error.details.status === 410)
    )
      return { state: 'none' }
    return { state: 'failed', reason: 'unavailable' }
  }
}
