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

/**
 * Popups go live through the GROS embed (owner decision 1, 15 Dec 2026).
 * Native Klaviyo form publishing is not offered to owners: it runs only
 * while the server sets exactly `POPUP_KLAVIYO_FORMS=on` (for the Grey
 * team). Taking an older popup's live form off works without it.
 */
export function klaviyoFormsOn(env: NodeJS.ProcessEnv = process.env) {
  return env.POPUP_KLAVIYO_FORMS === 'on'
}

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
      if (e.details.code === 'draft_required')
        return {
          state: 'held',
          note: 'Open this form in Klaviyo and save a draft before updating it from GROS. The live version was not changed.'
        }
      if (e.details.code === 'ab_test')
        return {
          state: 'held',
          note: 'This form has an A/B test. Manage it in Klaviyo before updating it from GROS.'
        }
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
  let formId = knownFormId
  try {
    formId = await upsertForm(live.client, form, knownFormId)
    await live.client.write(
      'POST',
      popupFormPaths.publish,
      formJobBody('form-publish-job', formId),
      'forms:write'
    )
    const confirmed = (await live.client.get(
      popupFormPath(formId),
      'forms:read'
    )) as { data?: { attributes?: { status?: string } } }
    if (confirmed.data?.attributes?.status !== 'live')
      return {
        state: 'held',
        formId,
        note: 'Klaviyo has not confirmed this form is live. Check the form in Klaviyo.',
        warnings: form.warnings
      }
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
    return { ...words, formId, warnings: form.warnings }
  }
}

async function upsertForm(
  client: KlaviyoClient,
  form: FormDefinition,
  knownFormId: string | null
) {
  if (knownFormId) {
    try {
      const snapshot = await client.get(
        popupFormPath(knownFormId),
        'forms:read'
      )
      const body = updateFromSnapshot(knownFormId, form, snapshot)
      await client.write(
        'PATCH',
        popupFormPath(knownFormId),
        body,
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

/** Klaviyo replaces the full definition: preserve live versions and IDs. */
export function updateFromSnapshot(
  formId: string,
  form: FormDefinition,
  snapshot: unknown
) {
  const data = (
    snapshot as {
      data?: {
        attributes?: {
          ab_test?: boolean
          definition?: { versions?: Record<string, unknown>[] }
        }
      }
    }
  )?.data?.attributes
  if (data?.ab_test)
    throw new KlaviyoError('rejected', {
      endpoint: popupFormPath(formId),
      code: 'ab_test'
    })
  const versions = data?.definition?.versions
  if (
    !Array.isArray(versions) ||
    versions.length === 0 ||
    versions.some((v) => !v || typeof v !== 'object')
  )
    throw new KlaviyoError('invalid_response', {
      endpoint: popupFormPath(formId)
    })
  const drafts = versions.filter((v) => v.status === 'draft')
  if (drafts.length !== 1 || typeof drafts[0]?.id !== 'number')
    throw new KlaviyoError('rejected', {
      endpoint: popupFormPath(formId),
      code: 'draft_required'
    })
  const target = drafts[0]!
  const replacement = form.definition.versions[0]!
  return {
    ...formUpdateBody(formId, form),
    data: {
      type: 'form',
      id: formId,
      attributes: {
        name: form.name,
        definition: {
          versions: versions.map((version) =>
            version === target
              ? {
                  ...replacement,
                  id: target.id,
                  status: target.status,
                  ab_test: target.ab_test,
                  channel: target.channel,
                  specialties: target.specialties
                }
              : version
          )
        }
      }
    }
  }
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
    const confirmed = (await live.client.get(
      popupFormPath(formId),
      'forms:read'
    )) as { data?: { attributes?: { status?: string } } }
    if (confirmed.data?.attributes?.status !== 'draft')
      return {
        state: 'held',
        formId,
        note: 'Klaviyo has not confirmed the form is off. Check it in Klaviyo.'
      }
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
