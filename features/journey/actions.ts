'use server'

import type { Route } from 'next'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import type { ActionResult } from '@/components/gros/action'
import { readCatalogLooks } from '@/features/admin-email-catalog/references'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { liveKlaviyoClient } from '@/features/popups/lists'
import {
  builtFlow,
  builtFlows,
  builtStore,
  journeyBuildOn,
  journeyRpc,
  journeySaveOn
} from './built'
import { saveFlowToKlaviyo, savePorts } from './save'
import { journeyView } from './read'
import { flowKinds, pickLooks, recipes } from './recipes'

const ownerOnly = 'Only the workspace owner can do this.'
const buildForm = z.object({ kind: z.enum(flowKinds), request: z.uuid() })

/**
 * FLOW-102: the owner's Build click. It makes the flow in GROS and one
 * design task per email for the owner's own Claude. Nothing is written to
 * Klaviyo and no paid AI runs here.
 */
export async function buildFlow(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const context = await requireRequestContext('client')
  if (!journeyBuildOn())
    return { error: 'Building flows is not turned on yet.' }
  if (context.tenantRole !== 'owner') return { error: ownerOnly }
  const parsed = buildForm.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: 'Reload the page and try again.' }
  const db = await createClient()
  const service = createServiceClient()
  if (!db || !service || process.env.AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' }
  const { kind, request } = parsed.data
  const recipe = recipes[kind]
  let flow = (await builtFlows(db, context.tenantId)).find(
    (f) => f.kind === kind
  )?.id
  if (!flow) {
    const view = await journeyView(context)
    if (view.state !== 'ready')
      return { error: 'Your Klaviyo flows could not be read. Try again soon.' }
    if (view.sample)
      return {
        error:
          'This is a sample store. Connect your Klaviyo account to build a flow.'
      }
    const slot = view.journey.stages
      .flatMap((s) => s.slots)
      .find((s) => s.key === recipe.slot)
    if (!view.journey.complete)
      return {
        error: 'GROS has not read all of your flows yet. Try again in a minute.'
      }
    if (slot?.flows.length)
      return { error: 'You already have this flow in Klaviyo.' }
    if (slot?.state === 'missing')
      return {
        error:
          'Your store does not send this signal to Klaviyo yet. Connect it first.'
      }
    const library = await readCatalogLooks(
      service,
      context.tenantId,
      recipe.emailTypes
    ).catch(() => null)
    if (!library)
      return { error: 'GROS could not read its designs. Try again.' }
    const looks = pickLooks(kind, library)
    if (!looks)
      return {
        error:
          'GROS has no designs for this flow in your kind of store yet. We are adding them.'
      }
    const made = await journeyRpc(db)('begin_journey_flow', {
      t: context.tenantId,
      request,
      flow_kind: kind,
      steps: recipe.steps.map((step, i) => ({
        reference: looks[i],
        waitHours: step.waitHours
      }))
    })
    if (made.error || typeof made.data !== 'string')
      return {
        error:
          made.error?.code === '42501'
            ? ownerOnly
            : made.error?.code === '23514'
              ? 'Wait a minute before building another flow.'
              : made.error?.code === 'PT409'
                ? 'Reload the page and try again.'
                : 'The flow could not be saved. Try again.'
      }
    flow = made.data
    revalidatePath('/journey')
  }
  redirect(`/journey/built/${flow}` as Route)
}

const deleteForm = z.object({ flow: z.uuid() })

/** Delete a flow that is still only in GROS. Its emails stop being designed. */
export async function deleteBuiltFlow(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner') return { error: ownerOnly }
  const parsed = deleteForm.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: 'Reload the page and try again.' }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' }
  const gone = await journeyRpc(db)('cancel_journey_flow', {
    t: context.tenantId,
    flow: parsed.data.flow
  })
  if (gone.error)
    return {
      error:
        gone.error.code === '42501'
          ? ownerOnly
          : gone.error.code === 'PT409'
            ? 'This flow is saved or being saved in Klaviyo, so it is not deleted from GROS alone.'
            : 'The flow could not be deleted. Try again.'
    }
  revalidatePath('/journey')
  redirect('/journey' as Route)
}

const saveForm = z.object({ flow: z.uuid() })

/**
 * FLOW-103: the owner's "Save in Klaviyo". One draft flow in the store's
 * own Klaviyo, made once however many clicks; nothing is turned on. While
 * the Klaviyo write lock is on, nothing is written and the owner is told.
 */
export async function saveBuiltFlow(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const context = await requireRequestContext('client')
  if (!journeySaveOn())
    return { error: 'Saving flows in Klaviyo is not turned on yet.' }
  if (context.tenantRole !== 'owner') return { error: ownerOnly }
  const parsed = saveForm.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: 'Reload the page and try again.' }
  const db = await createClient()
  const service = createServiceClient()
  if (!db || !service || process.env.AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' }
  const [flow, store] = await Promise.all([
    builtFlow(db, context.tenantId, parsed.data.flow),
    builtStore(db, context.tenantId)
  ])
  if (!flow) return { error: 'Reload the page and try again.' }
  if (flow.save?.state === 'saved')
    return { message: 'This flow is already saved in Klaviyo as a draft.' }
  const live = await liveKlaviyoClient(
    db,
    context.tenantId,
    process.env,
    15_000
  )
  if ('error' in live)
    return {
      error:
        live.error === 'Klaviyo is not connected live.'
          ? 'Connect your own Klaviyo account to save a flow there.'
          : live.error
    }
  const result = await saveFlowToKlaviyo({
    flow,
    store,
    client: live.client,
    ports: savePorts(db, service, context.tenantId, flow.id)
  })
  revalidatePath('/journey')
  revalidatePath(`/journey/built/${flow.id}`)
  if (result.state === 'saved')
    return {
      message:
        'Saved in Klaviyo as a draft. Nothing is sent until you turn it on.'
    }
  if (result.state === 'busy')
    return { message: 'GROS is already saving this flow. Reload in a moment.' }
  // What happened is recorded with the flow and shown beside its name.
  return {
    error:
      result.state === 'refused'
        ? result.note
        : 'Not saved in Klaviyo yet. The reason is beside the flow’s name.'
  }
}
