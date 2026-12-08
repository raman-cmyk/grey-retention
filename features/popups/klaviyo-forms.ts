import 'server-only'

/**
 * POP-001: pushing a brand popup into the brand's Klaviyo account as a
 * sign-up form, and taking it offline again. Talks to Klaviyo only through
 * the typed client (`write()`), which lets exactly the form endpoints
 * through once the write lock is released; while it is on, or in sample
 * mode, or when Klaviyo is not connected live, the popup is published in
 * GROS and recorded as `held`, with the reason in plain words.
 */

import {
  KlaviyoError,
  popupFormPath,
  popupFormPaths,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import { logger } from '@/lib/logger'
import { liveKlaviyoClient, type Db } from './lists'
import {
  formCreateBody,
  formJobBody,
  formUpdateBody,
  klaviyoFormDefinition,
  type FormDefinition,
  type FormSource
} from './klaviyo-form'
import { untyped } from './data'

export type KlaviyoFormState = 'none' | 'live' | 'off' | 'held' | 'failed'
export type FormSync = {
  state: KlaviyoFormState
  formId: string | null
  /** One short sentence for the owner's page. */
  note: string
}

const formsCallMs = 12_000

/** Plain words for what Klaviyo answered. */
export function formFailureWords(error: unknown): {
  state: 'held' | 'failed'
  note: string
} {
  const e = error instanceof KlaviyoError ? error : null
  switch (e?.kind) {
    case 'write_locked':
      return {
        state: 'held',
        note: 'Not in Klaviyo yet: the Klaviyo write lock is on.'
      }
    case 'bad_key':
      return {
        state: 'failed',
        note: 'Not in Klaviyo: your Klaviyo key no longer works. Connect Klaviyo again.'
      }
    case 'missing_scope':
      return {
        state: 'failed',
        note: 'Not in Klaviyo: your Klaviyo key cannot manage forms. Give it the Forms write permission in Klaviyo.'
      }
    case 'rate_limited':
    case 'unavailable':
      return {
        state: 'held',
        note: 'Not in Klaviyo yet: Klaviyo did not answer. GROS tries again when you publish.'
      }
    case 'rejected':
      return {
        state: 'failed',
        note: `Not in Klaviyo: Klaviyo refused the form${
          e?.details.code ? ` (${e.details.code})` : ''
        }.`
      }
    default:
      return {
        state: 'failed',
        note: 'Not in Klaviyo: Klaviyo answered in a way GROS does not understand.'
      }
  }
}

function formIdOf(body: unknown): string | null {
  const id = (body as { data?: { id?: unknown } } | null)?.data?.id
  return typeof id === 'string' && /^[A-Za-z0-9]{1,32}$/.test(id) ? id : null
}

/**
 * Creates or replaces the form, then publishes it. Returns what happened;
 * never throws for a Klaviyo answer.
 */
export async function pushPopupForm(
  db: Db,
  tenantId: string,
  source: FormSource,
  knownFormId: string | null
): Promise<FormSync & { warnings: string[] }> {
  const form = klaviyoFormDefinition(source)
  const live = await liveKlaviyoClient(db, tenantId, process.env, formsCallMs)
  if ('error' in live)
    return {
      state: 'held',
      formId: knownFormId,
      note: `Not in Klaviyo yet: ${live.error.replace(/\.$/, '')}.`,
      warnings: form.warnings
    }
  try {
    const formId = await upsertForm(live.client, form, knownFormId)
    await live.client.write(
      'POST',
      popupFormPaths.publish,
      formJobBody('form-publish-job', formId),
      'forms:write'
    )
    return {
      state: 'live',
      formId,
      note: 'Live in Klaviyo on your website.',
      warnings: form.warnings
    }
  } catch (error) {
    const words = formFailureWords(error)
    logger.warn('popups.form_push_failed', {
      kind: error instanceof KlaviyoError ? error.kind : 'unknown'
    })
    return { ...words, formId: knownFormId, warnings: form.warnings }
  }
}

async function upsertForm(
  client: KlaviyoClient,
  form: FormDefinition,
  knownFormId: string | null
) {
  if (knownFormId) {
    try {
      await client.write(
        'PATCH',
        popupFormPath(knownFormId),
        formUpdateBody(knownFormId, form),
        'forms:write'
      )
      return knownFormId
    } catch (error) {
      // The form was deleted in Klaviyo: make a new one.
      if (!(error instanceof KlaviyoError && error.details.status === 404))
        throw error
    }
  }
  const created = await client.write(
    'POST',
    popupFormPaths.create,
    formCreateBody(form),
    'forms:write'
  )
  const id = formIdOf(created)
  if (!id)
    throw new KlaviyoError('invalid_response', {
      endpoint: popupFormPaths.create
    })
  return id
}

/** Unpublishes the form in Klaviyo. */
export async function takePopupFormOffline(
  db: Db,
  tenantId: string,
  formId: string | null
): Promise<FormSync> {
  if (!formId) return { state: 'off', formId: null, note: 'Not in Klaviyo.' }
  const live = await liveKlaviyoClient(db, tenantId, process.env, formsCallMs)
  if ('error' in live)
    return {
      state: 'held',
      formId,
      note: `Still live in Klaviyo: ${live.error.replace(/\.$/, '')}.`
    }
  try {
    await live.client.write(
      'POST',
      popupFormPaths.unpublish,
      formJobBody('form-unpublish-job', formId),
      'forms:write'
    )
    return { state: 'off', formId, note: 'Off in Klaviyo.' }
  } catch (error) {
    const words = formFailureWords(error)
    return {
      state: words.state,
      formId,
      note: words.note
        .replace('Not in Klaviyo yet:', 'Still live in Klaviyo:')
        .replace('Not in Klaviyo:', 'Still live in Klaviyo:')
    }
  }
}

/** Remembers a push's outcome on the popup. */
export async function recordFormSync(
  db: Db,
  tenantId: string,
  popupId: string,
  sync: FormSync
) {
  const { error } = await untyped(db).rpc('set_popup_klaviyo_form', {
    t: tenantId,
    popup: popupId,
    form_id: sync.formId,
    state: sync.state,
    note: sync.note
  })
  if (error) logger.warn('popups.form_sync_not_recorded', { code: error.code })
}
