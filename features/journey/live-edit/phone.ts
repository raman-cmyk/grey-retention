import 'server-only'
import { z } from 'zod'
import type { ActionResult } from '@/components/gros/action'
import { klaviyoWritesUnlocked } from '@/lib/env/server'
import { logger } from '@/lib/logger'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import { createTemplate, deleteTemplate } from '@/lib/providers/klaviyo/drafts'
import { scopeWords } from '../save'

/**
 * FLOW-EDIT-002: "Send to my phone". Klaviyo can only send a test of a
 * template it has, so the email becomes one of its own there first. The
 * flow and its templates are not touched. One send a click, never repeated.
 */

/** GROS's own templates for this; the store never sees them in a flow. */
export const phoneTemplateName = 'GROS phone preview'
const keepMs = 60 * 60_000

function failureWords(error: unknown, asked: boolean): string {
  const e = error instanceof KlaviyoError ? error : null
  switch (e?.kind) {
    case 'bad_key':
      return 'Your Klaviyo key no longer works. Connect Klaviyo again.'
    case 'missing_scope':
      return `Your Klaviyo key is not allowed to do this. ${scopeWords(e.details.scope)}GROS needs read and write permission for Templates.`
    case 'rate_limited':
      return 'Klaviyo allows only a few test emails in a short time. Nothing was sent. Try again later.'
    case 'rejected':
      return 'Klaviyo said no to this test email. Nothing was sent.'
    default:
      return asked
        ? 'Klaviyo did not confirm it. Look in your inbox before you try again.'
        : 'Klaviyo did not answer. Nothing was sent. Try again in a minute.'
  }
}

export async function sendToPhone(
  client: KlaviyoClient,
  html: string,
  to: string
): Promise<ActionResult> {
  if (!klaviyoWritesUnlocked())
    return {
      error:
        'Changing Klaviyo from GROS is switched off, so GROS cannot send this yet.'
    }
  if (!client.sendTemplatePreview)
    return { error: 'Klaviyo is not connected live.' }
  let asked = false
  try {
    const template = await createTemplate(client, phoneTemplateName, html)
    asked = true
    await client.sendTemplatePreview(template, to)
    return {
      message: `Klaviyo is sending it to ${to}. It can take a minute. Open it on your phone.`
    }
  } catch (error) {
    const e = error instanceof KlaviyoError ? error : null
    logger.warn('journey.phone_send_failed', {
      asked,
      kind: e?.kind ?? 'unknown',
      status: e?.details.status ?? null,
      code: e?.details.code ?? null,
      pointer: e?.details.pointer ?? null
    })
    return { error: failureWords(error, asked) }
  }
}

const templates = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      attributes: z.object({
        name: z.string().nullish(),
        created: z.string().nullish()
      })
    })
  )
})
/**
 * Takes away what earlier test emails left in Klaviyo's templates: only
 * GROS's own, by their exact name, and only once Klaviyo is surely done.
 */
export async function clearPhoneTemplates(client: KlaviyoClient, now: Date) {
  try {
    const query = new URLSearchParams({
      'fields[template]': 'name,created',
      sort: 'created',
      filter: `equals(name,"${phoneTemplateName}")`
    })
    const { data } = templates.parse(
      await client.get(`/api/templates?${query}`, 'templates:read')
    )
    const old = data.filter(
      ({ attributes: a }) =>
        a.name === phoneTemplateName &&
        Date.parse(a.created ?? '') < now.getTime() - keepMs
    )
    for (const { id } of old) await deleteTemplate(client, id)
  } catch (error) {
    // A leftover template is harmless; the next test email tries again.
    logger.warn('journey.phone_templates_kept', {
      kind: error instanceof KlaviyoError ? error.kind : 'unknown'
    })
  }
}
