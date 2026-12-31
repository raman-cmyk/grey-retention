'use server'

import { ruleOffer } from '@/features/brand-rules/rules'
import { savedTest } from '@/features/ab-tests/store'
import { rulesForChat } from '@/features/brand-rules/store'
import type { RuleOffer } from '@/features/brand-rules/words'
import type { Route } from 'next'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import type { ActionResult } from '@/components/gros/action'
import {
  readCatalogLooks,
  catalogOpen
} from '@/features/admin-email-catalog/references'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { readSmsReadiness } from '@/lib/providers/klaviyo/sms-readiness'
import { createServiceClient } from '@/lib/supabase/service'
import { liveKlaviyoClient } from '@/features/popups/lists'
import { untyped } from '@/features/popups/data'
import {
  builtFlow,
  builtFlows,
  builtStore,
  type BuiltFlow,
  journeyBuildOn,
  journeyRpc,
  journeySaveOn,
  journeyTurnOnOn
} from './built'
import { saveFlowToKlaviyo, savePorts, textsNotReady } from './save'
import {
  journeySettings,
  readFlowNow,
  sendingCallMs,
  sendingFailureWords,
  sendingPorts,
  setFlowSending
} from './sending'
import { askedFor, type Asked } from './ask-time'
import { needsAnswer, talkAboutFlow, talkTurns } from './talk'
import {
  goesOut,
  messageName,
  minutesOf,
  movedTo,
  newPosition,
  seenOf,
  timesProblem,
  withNew,
  without
} from './times'
import { goneWords } from './words'
import { signalKeys, signals, subscription } from './map'
import { chosenPack } from './pack-store'
import { packKeys, packOf } from './packs'
import { checkJourney, forgetFlows, journeyView } from './read'
import {
  flowKinds,
  messagesOf,
  needsOrders,
  pickAddedLook,
  pickLooks,
  recipes,
  textPlans,
  type FlowKind,
  type FlowPlan,
  type Look
} from './recipes'
import { originalKey, planFor, templateKeySchema } from './template-library'
import { readTemplateLibrary } from './template-library-read'

const ownerOnly = 'Only the workspace owner can do this.'

type Db = NonNullable<Awaited<ReturnType<typeof createClient>>>
type Service = NonNullable<ReturnType<typeof createServiceClient>>

/** The designs an email of this flow can be laid out from. */
async function looksFor(
  db: Db,
  service: Service,
  tenantId: string,
  kind: FlowKind
): Promise<{ looks: Look[] } | { error: string }> {
  // The store's own design pack comes first, whatever its niche (PACK-001).
  const choice = await chosenPack(db, tenantId)
  if (choice.failed)
    return { error: 'GROS could not read your design pack. Try again.' }
  if (choice.designs) {
    const open = await catalogOpen(service, tenantId).catch(() => null)
    if (!open)
      return {
        error:
          open === null
            ? 'GROS could not read your brand. Try again.'
            : 'GROS does not know your brand yet. Set it up in Brand first.'
      }
  }
  const library: Look[] | null =
    choice.designs?.emails ??
    (await readCatalogLooks(service, tenantId, recipes[kind].emailTypes).catch(
      () => null
    ))
  if (!library) return { error: 'GROS could not read its designs. Try again.' }
  return library.length
    ? { looks: library }
    : {
        error: choice.designs
          ? 'Your design pack has no emails right now. Choose another one in Design pack.'
          : 'GROS has no designs for this flow in your kind of store yet. We are adding them.'
      }
}

const buildForm = z.object({
  kind: z.enum(flowKinds),
  request: z.uuid(),
  /** The version with texts (FLOW-115). */
  texts: z.literal('on').optional(),
  /** An admin's template, in the version the owner saw. */
  template: templateKeySchema.optional(),
  revision: z.coerce.number().int().min(1).optional()
})

const templateChanged =
  'This template was just changed. Reload the page and look at it again.'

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
  const texts = parsed.data.texts === 'on'
  const { template: key, revision } = parsed.data
  if ((texts && !key && !textPlans[kind]) || !key !== !revision)
    return { error: 'Reload the page and try again.' }
  const recipe = recipes[kind]
  let flow = (await builtFlows(db, context.tenantId)).find(
    (f) => f.kind === kind
  )?.id
  if (!flow) {
    // FLOW-TEMPLATES-001: the messages an admin wrote, never a guess.
    let plan: FlowPlan | null = null
    if (key) {
      const library = await readTemplateLibrary(db).catch(() => null)
      if (!library)
        return { error: 'GROS could not read this template. Try again.' }
      const one = library.find((t) => t.key === key)
      if (
        !one?.changed ||
        one.revision !== revision ||
        one.card.hidden ||
        one.card.kind !== kind
      )
        return { error: templateChanged }
      plan = planFor(one.card)
      if (texts !== plan.some((m) => m.channel === 'text'))
        return { error: templateChanged }
    } else {
      // GROS's own recipe also stands without the library, but not hidden.
      const own = originalKey(kind, texts)
      const library = await readTemplateLibrary(db).catch(() => [])
      if (library.find((t) => t.key === own)?.card.hidden)
        return { error: templateChanged }
    }
    const messages = messagesOf(kind, texts, plan)
    const view = await journeyView(context, { fresh: true })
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
    if (!slot)
      return {
        error:
          'Your store sends no subscriptions to Klaviyo, so nothing would start this flow.'
      }
    if (slot.flows.length)
      return { error: 'You already have this flow in Klaviyo.' }
    if (slot.beside[0])
      return {
        error: `Your flow “${slot.beside[0].name}” starts the same way, so some people would get both.`
      }
    if (slot.state === 'missing')
      return {
        error:
          'Your store does not send this signal to Klaviyo yet. Connect it first.'
      }
    // Before Claude designs anything: Save would refuse it (FLOW-110).
    if (
      needsOrders(kind) &&
      view.journey.signals.find((s) => s.key === 'order')?.state === 'missing'
    )
      return {
        error:
          'Your store does not send orders to Klaviyo yet, so this flow would not stop for people who buy. Connect your store platform to Klaviyo first.'
      }
    // Before Claude writes a text: Save would refuse the flow (FLOW-115).
    if (texts) {
      // These come with the database that knows texts: an older one, in the
      // minute of a release, would make every text an email.
      if (!(await journeySettings(db, context.tenantId)))
        return {
          error: 'The flow could not be started. Try again in a minute.'
        }
      const live = await liveKlaviyoClient(
        db,
        context.tenantId,
        process.env,
        6_000
      )
      const cannot =
        'error' in live
          ? null
          : textsNotReady(
              await readSmsReadiness(live.client),
              'Build',
              'Or build the flow with emails only.'
            )
      if (cannot) return { error: cannot }
    }
    const found = await looksFor(db, service, context.tenantId, kind)
    if ('error' in found) return found
    const looks = pickLooks(
      kind,
      found.looks,
      messages.filter((m) => m.email !== null).length
    )!
    const made = await journeyRpc(db)('begin_journey_flow', {
      t: context.tenantId,
      request,
      flow_kind: kind,
      steps: messages.map((m) => ({
        // A text has no look; its row holds the first email's.
        reference: looks[m.email ?? 0],
        waitHours: m.waitHours,
        ...(texts || plan
          ? { waitMinutes: m.waitMinutes, channel: m.channel }
          : {})
      })),
      ...(plan ? { template: key, template_revision: revision } : {})
    })
    if (made.error || typeof made.data !== 'string')
      return {
        error:
          made.error?.code === '42501'
            ? ownerOnly
            : made.error?.code === '23514'
              ? 'Wait a minute before building another flow.'
              : made.error?.code === 'PT409'
                ? made.error.details === 'template'
                  ? templateChanged
                  : 'Reload the page and try again.'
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

const saveForm = z.object({
  flow: z.uuid(),
  /** Only for a flow that starts from a list (FLOW-109). */
  list: z
    .string()
    .regex(/^[A-Za-z0-9_-]{0,64}$/)
    .optional()
})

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
    return { message: 'This flow is already saved in Klaviyo.' }
  // The store's own choice, read now: a flow is never saved with a guess.
  const settings = await journeySettings(db, context.tenantId)
  if (!settings)
    return { error: 'GROS could not read your settings. Try again.' }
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
    ports: {
      ...savePorts(db, service, context.tenantId, flow.id),
      // ABT-001: half of the people get version B of its A/B test.
      test: savedTest(db, service, context.tenantId, flow.id)
    },
    list: parsed.data.list || null,
    smartSending: settings.smartSending,
    textSmartSending: settings.textSmartSending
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

const connectWords = 'Connect your own Klaviyo account first.'
const turnForm = z.object({ flow: z.uuid(), want: z.enum(['live', 'off']) })

/**
 * FLOW-104: the owner's Turn on or Turn off for a flow GROS saved in the
 * store's own Klaviyo. The flow's id comes from GROS's own record, never
 * from the page. While the Klaviyo write lock is on, nothing is written.
 */
export async function turnBuiltFlow(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const context = await requireRequestContext('client')
  if (!journeyTurnOnOn())
    return { error: 'Turning flows on from GROS is not switched on yet.' }
  if (context.tenantRole !== 'owner') return { error: ownerOnly }
  const parsed = turnForm.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: 'Reload the page and try again.' }
  const db = await createClient()
  const service = createServiceClient()
  if (!db || !service || process.env.AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' }
  const flow = await builtFlow(db, context.tenantId, parsed.data.flow)
  if (!flow) return { error: 'Reload the page and try again.' }
  const live = await liveKlaviyoClient(
    db,
    context.tenantId,
    process.env,
    sendingCallMs
  )
  if ('error' in live)
    return {
      error:
        live.error === 'Klaviyo is not connected live.'
          ? connectWords
          : live.error
    }
  const result = await setFlowSending({
    flow,
    want: parsed.data.want,
    client: live.client,
    ports: sendingPorts(service, context.tenantId, flow.id, context.userId)
  })
  await forgetFlows(context.tenantId)
  revalidatePath('/journey')
  revalidatePath(`/journey/built/${flow.id}`)
  switch (result.state) {
    case 'live':
      return {
        message: result.changed
          ? 'This flow is on. Klaviyo confirmed it.'
          : 'This flow was already on in Klaviyo.'
      }
    case 'off':
      return {
        message: result.changed
          ? 'This flow is off. Klaviyo confirmed it.'
          : 'This flow was already off in Klaviyo.'
      }
    case 'gone':
      return { error: goneWords }
    default:
      return { error: result.note }
  }
}

const removeForm = z.object({ flow: z.uuid() })

/**
 * FLOW-104: a saved flow that Klaviyo no longer has is removed from GROS,
 * so the owner can build it again. GROS asks Klaviyo first; it deletes
 * nothing there.
 */
export async function removeGoneFlow(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner') return { error: ownerOnly }
  const parsed = removeForm.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: 'Reload the page and try again.' }
  const db = await createClient()
  const service = createServiceClient()
  if (!db || !service || process.env.AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' }
  const flow = await builtFlow(db, context.tenantId, parsed.data.flow)
  const id = flow?.save?.state === 'saved' ? flow.save.klaviyoFlow : null
  if (!flow || !id) return { error: 'Reload the page and try again.' }
  const live = await liveKlaviyoClient(
    db,
    context.tenantId,
    process.env,
    sendingCallMs
  )
  if ('error' in live)
    return {
      error:
        live.error === 'Klaviyo is not connected live.'
          ? connectWords
          : live.error
    }
  let now: Awaited<ReturnType<typeof readFlowNow>>
  try {
    now = await readFlowNow(live.client, id)
  } catch (error) {
    return {
      error: sendingFailureWords(error).replace(
        'Nothing was changed.',
        'Nothing was removed.'
      )
    }
  }
  if (now !== 'gone')
    return {
      error:
        'This flow is still in your Klaviyo, so GROS keeps it. Reload the page.'
    }
  const recorded = await sendingPorts(
    service,
    context.tenantId,
    flow.id,
    context.userId
  ).mark('gone', id)
  if (!recorded) return { error: 'The flow could not be removed. Try again.' }
  const removed = await journeyRpc(db)('cancel_journey_flow', {
    t: context.tenantId,
    flow: flow.id
  })
  if (removed.error)
    return {
      error:
        removed.error.code === '42501'
          ? ownerOnly
          : 'The flow could not be removed. Try again.'
    }
  revalidatePath('/journey')
  redirect('/journey' as Route)
}

const smartForm = z.object({
  enabled: z.enum(['on', 'off']),
  channel: z.enum(['email', 'text'])
})

/**
 * FLOW-104: the owner's Smart Sending switch for the flows GROS makes. It
 * is read when a flow is saved; nothing is changed in Klaviyo here.
 */
export async function setSmartSending(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner') return { error: ownerOnly }
  const parsed = smartForm.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: 'Reload the page and try again.' }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' }
  const on = parsed.data.enabled === 'on'
  const text = parsed.data.channel === 'text'
  const saved = await journeyRpc(db)(
    text ? 'set_journey_text_smart_sending' : 'set_journey_smart_sending',
    { t: context.tenantId, enabled: on }
  )
  if (saved.error)
    return {
      error:
        saved.error.code === '42501'
          ? ownerOnly
          : 'The setting could not be saved. Try again.'
    }
  revalidatePath('/settings')
  return {
    message: `Smart Sending for ${text ? 'texts' : 'emails'} is ${on ? 'on' : 'off'} for flows GROS saves from now on.`
  }
}

const packForm = z.object({ pack: z.enum(packKeys) })

/**
 * FLOW-105: the owner's design pack. Every flow GROS builds from now on is
 * designed in it; a flow that is already built keeps the look it has.
 */
export async function chooseDesignPack(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner') return { error: ownerOnly }
  const parsed = packForm.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: 'Reload the page and try again.' }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' }
  const saved = await journeyRpc(db)('set_journey_design_pack', {
    t: context.tenantId,
    pack: parsed.data.pack
  })
  if (saved.error)
    return {
      error:
        saved.error.code === '42501'
          ? ownerOnly
          : 'Your choice could not be saved. Try again.'
    }
  revalidatePath('/journey/design')
  revalidatePath('/journey')
  return {
    message: `Flows you build from now on use ${packOf(parsed.data.pack)?.name}.`
  }
}

const designsForm = z.object({ pack: z.uuid() })

/**
 * PACK-001: the owner picks a pack of real emails. Flows built from now on
 * are laid out from its emails; a built flow keeps the ones it has.
 */
export async function chooseDesigns(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner') return { error: ownerOnly }
  const parsed = designsForm.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: 'Reload the page and try again.' }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' }
  const saved = await journeyRpc(db)('choose_design_pack', {
    t: context.tenantId,
    pack: parsed.data.pack
  })
  if (saved.error)
    return {
      error:
        saved.error.code === '42501'
          ? ownerOnly
          : saved.error.code === 'PT409'
            ? 'This pack is no longer offered. Reload the page.'
            : 'Your choice could not be saved. Try again.'
    }
  revalidatePath('/journey/design')
  revalidatePath('/journey')
  return { message: 'Flows you build from now on use this pack.' }
}

const signalForm = z.object({ signal: z.enum(signalKeys) })

/** FLOW-105: look in Klaviyo again for one signal. Read only. */
export async function checkSignal(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const context = await requireRequestContext('client')
  const parsed = signalForm.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: 'Reload the page and try again.' }
  const view = await checkJourney(context)
  if (view.state === 'unavailable') return { error: view.reason }
  if (view.state !== 'ready')
    return {
      error: 'Klaviyo is not connected any more. Connect it again in Settings.'
    }
  revalidatePath('/journey/setup')
  const { name } = signals[parsed.data.signal]
  const found = view.journey.signals.find((s) => s.key === parsed.data.signal)
  const state = found?.state
  if (state === 'arriving') return { message: `“${name}” reaches Klaviyo now.` }
  // Klaviyo knows the event, but none came in the last 30 days.
  if (state === 'quiet')
    return {
      message: found?.last
        ? `“${name}” is in Klaviyo, but none arrived in the last 30 days.`
        : `“${name}” is in Klaviyo, but none has arrived yet.`
    }
  return state === 'missing'
    ? {
        error: subscription(parsed.data.signal)
          ? 'Not in Klaviyo yet. Klaviyo only knows an event after the first one arrives. Send the sample events from your subscription app, then check again.'
          : 'Not in Klaviyo yet. A new connection can take a few minutes to send its first one.'
      }
    : { error: 'Klaviyo did not give a clear answer. Try again soon.' }
}

const flowMoved =
  'This flow changed since you opened this page. Look at it again, then ask once more.'

/** Why a change was refused, in the owner's words (migration 20261230130000). */
const changeRefused = (
  error: { code?: string; details?: string | null },
  otherwise: string
) => {
  if (error.code === '42501') return ownerOnly
  if (error.code === '23514')
    return 'There are 10 open changes already. Let your Claude make them first.'
  if (error.code !== 'PT409') return otherwise
  switch (error.details) {
    case 'working':
      return 'Claude is working on this one. Try again when it is saved.'
    case 'klaviyo':
      return 'This flow is in Klaviyo, or being saved there. Reload the page to go on.'
    case 'again':
      return 'Your earlier words were saved. Reload the page to see them.'
    case 'full':
      return 'This one was changed too many times to change again here.'
    case 'moved':
      return flowMoved
    case 'order':
      return 'Another message of this flow goes out at that time, or was moved past it. Move that one first.'
    case 'six':
      return 'A flow has 6 messages at most. Take one out first.'
    case 'many':
      return 'Too many messages were added to this flow and taken out again. Build the flow again to add more.'
    case 'last':
      return 'A flow keeps at least one email. To stop the whole flow, delete it.'
    case 'first':
      return 'This is the first version, so there is nothing to go back to.'
    default:
      return 'This flow was deleted. Reload the page.'
  }
}

const askForm = z.object({
  request: z.uuid(),
  flow: z.uuid(),
  email: z.coerce.number().int().min(1).max(30),
  /** Each message and its time, as the page showed them (FLOW-118). */
  seen: z.string().max(200),
  words: z.string().trim().min(1).max(500),
  /** What was said before in this conversation (FLOW-119). */
  turns: z.string().max(12_000).optional()
})
const turnsOf = (value?: string) => {
  try {
    return talkTurns.safeParse(JSON.parse(value ?? '[]')).data ?? []
  } catch {
    return []
  }
}
/**
 * FLOW-121: one more message in the flow, and its task for the owner's own
 * Claude. No AI runs here and nothing goes to Klaviyo.
 */
async function addMessage(
  db: Db,
  tenantId: string,
  flow: BuiltFlow,
  asked: Extract<Asked, { do: 'add' }>,
  form: { request: string; words: string; seen: string }
): Promise<ActionResult> {
  const { channel, minutes, about } = asked
  const taken = flow.emails.find((e) => minutesOf(e) === minutes)
  if (taken)
    return {
      error: `${messageName(taken, flow.emails)} goes out ${goesOut(minutes)} already. Choose another time for the new ${channel}.`
    }
  const all = withNew(flow.emails, channel, minutes)
  const problem = timesProblem(flow.kind, all, newPosition)
  if (problem) return { error: problem }
  let reference: string | null = null
  if (channel === 'text') {
    // Before Claude writes it: Save would refuse the flow (FLOW-115).
    if (!flow.texts) {
      const live = await liveKlaviyoClient(db, tenantId, process.env, 6_000)
      const cannot =
        'error' in live
          ? null
          : textsNotReady(
              await readSmsReadiness(live.client),
              'Send',
              'Or add an email.'
            )
      if (cannot) return { error: cannot }
    }
  } else {
    const service = createServiceClient()
    if (!service) return { error: 'Please sign in again.' }
    const [found, has] = await Promise.all([
      looksFor(db, service, tenantId, flow.kind),
      // The designs the emails of this flow have already.
      untyped(service)
        .from('reference_campaigns')
        .select('reference_id')
        .eq('tenant_id', tenantId)
        .in(
          'id',
          flow.emails.filter((e) => e.channel !== 'text').map((e) => e.job)
        )
    ])
    if ('error' in found) return found
    if (has.error) return { error: 'This flow could not be read. Try again.' }
    reference = pickAddedLook(
      flow.kind,
      found.looks,
      (has.data ?? []).map((x) => String(x.reference_id))
    )
  }
  const made = await journeyRpc(db)('add_journey_flow_message', {
    t: tenantId,
    request: form.request,
    flow: flow.id,
    kind: channel,
    words: form.words,
    seen: JSON.parse(form.seen),
    at_minutes: minutes,
    about,
    reference
  })
  if (made.error)
    return {
      error: changeRefused(
        made.error,
        'Your message could not be added. Try again.'
      )
    }
  return {
    message: `${messageName({ position: newPosition, ...(channel === 'text' ? { channel } : {}) }, all)} goes out ${goesOut(minutes)}.`
  }
}

/** `reply`: GROS answered and changed nothing. `note`: said after a change. */
export type FlowAnswer = ActionResult & {
  reply?: string
  note?: string
  /** BRAND-RULES-001: a hard rule GROS offers with its answer. */
  rule?: RuleOffer
}

/**
 * FLOW-107: the owner asks for a change to one email. GROS keeps the words
 * and opens the email again; their own Claude makes the change. FLOW-118:
 * another time, a message to take out, or one more (FLOW-121), GROS does
 * itself at once.
 * FLOW-119: a question gets an answer, and changes nothing.
 */
export async function askFlowChange(
  _state: ActionResult,
  form: FormData
): Promise<FlowAnswer> {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner') return { error: ownerOnly }
  const parsed = askForm.safeParse(Object.fromEntries(form))
  if (!parsed.success)
    return { error: 'Say what to change in at most 500 characters.' }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' }
  const { request, flow, email, seen, words } = parsed.data
  const turns = turnsOf(parsed.data.turns)
  const now = await builtFlow(db, context.tenantId, flow)
  if (!now) return { error: 'This flow could not be read just now. Try again.' }
  const asked = askedFor(words, now.kind, now.emails, email)
  // On an old page "the second email" can be another one by now.
  if (asked.do !== 'claude' && seen !== seenOf(now.emails)) {
    revalidatePath(`/journey/built/${flow}`)
    return { error: flowMoved }
  }
  if (asked.do === 'say') return { error: asked.words }
  if (asked.do === 'add') {
    const added = await addMessage(db, context.tenantId, now, asked, {
      request,
      words,
      seen
    })
    revalidatePath(`/journey/built/${flow}`)
    return added
  }
  if (asked.do !== 'claude') {
    const about = now.emails.find((e) => e.position === asked.position)!
    const name = messageName(about, now.emails)
    const minutes = asked.do === 'time' ? asked.minutes : null
    if (minutes === minutesOf(about))
      return { error: `${name} goes out ${goesOut(minutes)} already.` }
    const problem = timesProblem(
      now.kind,
      minutes === null
        ? without(now.emails, about.position)
        : movedTo(now.emails, about.position, minutes),
      about.position
    )
    if (problem) return { error: problem }
    const moved = await journeyRpc(db)('time_journey_flow_message', {
      t: context.tenantId,
      request,
      flow,
      message: about.position,
      words,
      seen: JSON.parse(seen),
      to_minutes: minutes
    })
    revalidatePath(`/journey/built/${flow}`)
    if (moved.error)
      return {
        error: changeRefused(
          moved.error,
          'Your change could not be saved. Try again.'
        )
      }
    return {
      message:
        minutes === null
          ? `${name} is out of this flow.`
          : `${name} goes out ${goesOut(minutes)} now.`,
      ...(minutes === null || about.state === 'waiting'
        ? {}
        : { note: 'Its words stay the same, so read them once more.' })
    }
  }
  const about = now.emails.find((e) => e.position === email)
  const working = about?.state === 'designing'
  // Refused below anyway: no AI for it.
  const closed =
    now.save?.held || (working && !about?.html && !about?.text?.trim())
  const own = closed
    ? { rules: [], turnedDown: [] }
    : await rulesForChat(db, context)
  const talk = closed
    ? null
    : await talkAboutFlow(context.tenantId, now, email, words, turns, own)
  const heard = ruleOffer(talk?.rule, {
    latest: words,
    earlier: turns.filter((t) => t.who === 'owner').map((t) => t.words),
    known: [...own.rules.map((r) => r.rule), ...own.turnedDown]
  })
  const rule = heard ? { rule: heard } : {}
  if (talk?.kind === 'answer') return { reply: talk.reply, ...rule }
  // Asking for a change opens the email again, so a question never may.
  if (!talk && !closed && needsAnswer(words, turns))
    return {
      error:
        'I cannot answer right now, and nothing was changed. Try again in a moment, or tell me exactly what to change.'
    }
  // A question about the draft is fine now; a change would stop Claude halfway.
  if (working)
    return {
      error:
        'Claude is still working on this one, so I cannot change it yet. Send this again when it is saved.'
    }
  // "Yes, do that" says nothing to Claude without what was said before.
  const change = (turns.length && talk?.request) || words
  const made = await journeyRpc(db)('ask_journey_flow_change', {
    t: context.tenantId,
    request,
    flow,
    email,
    words: change
  })
  // Refused too: what the page shows is then not how the email stands.
  revalidatePath(`/journey/built/${flow}`)
  if (made.error)
    return {
      error: changeRefused(
        made.error,
        'Your change could not be saved. Try again.'
      )
    }
  const saved = 'Saved. Open Claude to make the change.'
  return {
    message: talk?.reply ? `${talk.reply} ${saved}` : saved,
    ...rule
  }
}

const undoForm = z.object({ flow: z.uuid(), change: z.uuid() })

/** FLOW-107: the design from before a change is the email again. */
export async function undoFlowChange(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner') return { error: ownerOnly }
  const parsed = undoForm.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: 'Reload the page and try again.' }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' }
  const { flow, change } = parsed.data
  const undone = await journeyRpc(db)('undo_journey_flow_change', {
    t: context.tenantId,
    flow,
    change
  })
  revalidatePath(`/journey/built/${flow}`)
  if (undone.error)
    return {
      error: changeRefused(
        undone.error,
        'The change could not be taken back. Try again.'
      )
    }
  // What came back can break a rule of the flow with what was added since
  // (two texts about a cart). Save refuses it, so the owner hears it now.
  const now = await builtFlow(db, context.tenantId, flow).catch(() => null)
  const problem = now ? timesProblem(now.kind, now.emails) : null
  return {
    message: [
      undone.data === true
        ? 'Taken back. It is as it was before.'
        : 'Taken back. Your Claude will not make this change.',
      problem ? `But this flow cannot be saved like this. ${problem}` : ''
    ]
      .join(' ')
      .trim()
  }
}
