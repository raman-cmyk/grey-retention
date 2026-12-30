'use server'

import { ruleOffer } from '@/features/brand-rules/rules'
import { readOwnerRules, readTurnedDown } from '@/features/brand-rules/store'
import type { RuleOffer } from '@/features/brand-rules/words'
import { withoutBlocked } from './blocked'
import type { Route } from 'next'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { z } from 'zod'
import type { ActionResult } from '@/components/gros/action'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { liveKlaviyoClient } from '@/features/popups/lists'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { defaultRange } from '../live'
import { flowResults, flowView, forgetFlows } from '../read'
import { talkTurns } from '../talk'
import { emailEditsOf, goingOut, toPush, type LiveChange } from './draft'
import { editEmail } from './email-edit'
import { within } from './facts'
import { clearPhoneTemplates, sendToPhone } from './phone'
import { jobsBack, jobsOf, pushCallMs, pushLiveFlow } from './push'
import {
  beginPush,
  pushPorts,
  rawEmail,
  readDraft,
  readPushes,
  saveDraft,
  type LiveDraft,
  type Refused
} from './store'
import { askAboutLiveFlow, changesFrom, type OpenEmail } from './talk'

const reload = 'Reload the page and try again.'
const refusedWords: Record<Refused, string> = {
  pushing: 'This flow is being pushed right now. Try again in a minute.',
  moved: 'Your changes moved on in another window. Reload the page.',
  failed: 'Your changes could not be saved. Try again.'
}
const flowId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
const editHref = (flow: string) => `/journey/${flow}/edit` as Route

/** The owner, their own database access and the draft; or why not. */
async function owned(flow: string) {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner')
    return { error: 'Only the workspace owner can do this.' }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' }
  const draft = await readDraft(db, context.tenantId, flow)
  if (!draft)
    return { error: 'Your changes could not be read. Try again in a minute.' }
  return { context, db, draft }
}

const askForm = z.object({
  flow: flowId,
  message: z.string().max(64),
  part: z.string().trim().max(400).optional(),
  words: z.string().trim().min(1).max(500),
  turns: z.string().max(20_000)
})
const turnsOf = (value: string) => {
  try {
    return talkTurns.catch([]).parse(JSON.parse(value))
  } catch {
    return []
  }
}
type ChatResult = ActionResult & {
  reply?: string
  note?: string
  rule?: RuleOffer
}

/** The owner says something: an answer, or changes in the draft. */
export async function askLiveFlow(
  _state: ActionResult,
  form: FormData
): Promise<ChatResult> {
  const parsed = askForm.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: reload }
  const { flow: id, message, part, words } = parsed.data
  const it = await owned(id)
  if ('error' in it) return { error: it.error }
  const { context, db, draft } = it
  if (draft.changes.length >= 90)
    return {
      error: 'That is a lot of changes. Push these first, then we go on.'
    }
  const view = await flowView(context, id)
  if (view.state !== 'ready')
    return { error: 'Klaviyo did not give this flow just now. Try again.' }
  const { flow } = view
  // Kept for an hour, so mostly there at once. A draft sends nothing: no
  // question to Klaviyo, as on the flow's page.
  const did =
    flow.status === 'draft'
      ? null
      : within(5_000, flowResults(context, id, defaultRange))
  const at = flow.actions.get(message)
  let open: OpenEmail | null = null
  if (at?.kind === 'message' && at.channel === 'email' && at.templateId) {
    const raw = await rawEmail(view.client, at)
    if (!('missing' in raw))
      open = {
        step: at.id,
        template: at.templateId,
        html: raw.html,
        edits: emailEditsOf(goingOut(flow, draft.changes), at.id)
      }
  }
  const turns = turnsOf(parsed.data.turns)
  // The words are written here, so never without his rules.
  const own = await readOwnerRules(db, context.tenantId).then(
    async (rules) => ({
      rules,
      turnedDown: await readTurnedDown(db, context.tenantId).catch(() => [])
    }),
    () => null
  )
  if (!own)
    return {
      error:
        'I could not read your do’s and don’ts just now. Nothing was changed. Try again.'
    }
  const answer = await askAboutLiveFlow({
    own,
    tenantId: context.tenantId,
    flow,
    changes: draft.changes,
    openId: at?.id ?? null,
    open,
    words,
    part: part || null,
    turns,
    facts: { metrics: view.metrics, results: await did }
  })
  if (!answer)
    return {
      error: 'I could not answer just now. Nothing was changed. Try again.'
    }
  const heard = ruleOffer(answer.rule, {
    latest: words,
    earlier: turns.filter((t) => t.who === 'owner').map((t) => t.words),
    known: [...own.rules.map((r) => r.rule), ...own.turnedDown]
  })
  const rule = heard ? { rule: heard } : {}
  const wished = changesFrom({
    answer,
    words,
    flow,
    changes: draft.changes,
    open
  })
  const { made, problems } = withoutBlocked(wished, own.rules)
  if (!made.length)
    // GROS never says it did something that did not happen.
    return {
      ...rule,
      reply: problems.length
        ? problems.join(' ')
        : answer.steps.length || answer.email_edits.length
          ? 'It is already like that, so there is nothing to change.'
          : answer.reply || 'Tell me a bit more.'
    }
  const changes = [...draft.changes, ...made]
  const refused =
    changes.length > 100
      ? 'failed'
      : await saveDraft(db, context.tenantId, id, draft.version, changes)
  if (refused) return { error: refusedWords[refused] }
  revalidatePath(editHref(id))
  return {
    note: [answer.reply, ...problems].filter(Boolean).join(' '),
    ...rule
  }
}

/** One change to the draft itself, on what it holds now. */
async function change(
  flow: string,
  how: (changes: LiveDraft['changes']) => LiveChange[]
): Promise<ActionResult> {
  const it = await owned(flow)
  if ('error' in it) return { error: it.error }
  const refused = await saveDraft(
    it.db,
    it.context.tenantId,
    flow,
    it.draft.version,
    how(it.draft.changes)
  )
  if (refused) return { error: refusedWords[refused] }
  revalidatePath(editHref(flow))
  return {}
}

const undoForm = z.object({ flow: flowId, ask: z.uuid() })
export async function undoLiveAsk(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const parsed = undoForm.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: reload }
  return change(parsed.data.flow, (all) =>
    all.filter((c) => c.ask !== parsed.data.ask)
  )
}

const outForm = z.object({
  flow: flowId,
  change: z.uuid(),
  want: z.enum(['out', 'in', 'remove'])
})
/** Leave one change out of the push, take it in again, or drop it. */
export async function leaveOut(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const parsed = outForm.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: reload }
  const { flow, want, change: id } = parsed.data
  return change(flow, (all) =>
    want === 'remove'
      ? all.filter((c) => c.id !== id)
      : all.map((c) => (c.id === id ? { ...c, out: want === 'out' } : c))
  )
}

const phoneForm = z.object({
  flow: flowId,
  message: flowId,
  seen: z.coerce.number().int().min(0),
  version: z.enum(['live', 'new']),
  to: z.string().trim().max(254).pipe(z.email())
})
/** The owner's Send to my phone: one test email of what the page shows. */
export async function sendPhone(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const parsed = phoneForm.safeParse(Object.fromEntries(form))
  if (!parsed.success)
    return {
      error: parsed.error.issues.every((i) => i.path[0] === 'to')
        ? 'This is not an email address. Check it and try again.'
        : reload
    }
  const { flow: id, message, seen, version, to } = parsed.data
  const it = await owned(id)
  if ('error' in it) return { error: it.error }
  const { context, db, draft } = it
  if (version === 'new' && draft.version !== seen)
    return { error: refusedWords.moved }
  const view = await flowView(context, id)
  if (view.state !== 'ready')
    return { error: 'Klaviyo did not give this flow just now. Try again.' }
  if (view.sample)
    return { error: 'Connect your own Klaviyo first. This is sample data.' }
  const live = await liveKlaviyoClient(
    db,
    context.tenantId,
    process.env,
    pushCallMs
  )
  if ('error' in live) return { error: live.error }
  const at = view.flow.actions.get(message)
  if (at?.kind !== 'message' || at.channel !== 'email') return { error: reload }
  const raw = await rawEmail(live.client, at)
  if ('missing' in raw) return { error: raw.missing }
  let html = raw.html
  if (version === 'new')
    try {
      const edits = emailEditsOf(goingOut(view.flow, draft.changes), at.id)
      if (edits.length) html = editEmail(html, edits)
    } catch {
      return {
        error:
          'This email changed in Klaviyo in the meantime. Nothing was sent. Reload the page.'
      }
    }
  const result = await sendToPhone(live.client, html, to)
  if (result.message) after(() => clearPhoneTemplates(live.client, new Date()))
  return result
}

const pushForm = z.object({
  flow: flowId,
  seen: z.coerce.number().int().min(0)
})
const restoreForm = pushForm.extend({ push: z.uuid() })
/** The changes the owner saw on the page, no more and no fewer. */
const liveForm = pushForm.extend({ changes: z.string().max(5000) })

/** The owner's click on Push to live, or on Put the old version back. */
async function push(
  flow: string,
  seen: number,
  restores: string | null,
  checked: string | null
): Promise<ActionResult> {
  const it = await owned(flow)
  if ('error' in it) return { error: it.error }
  const { context, db, draft } = it
  const service = createServiceClient()
  if (!service) return { error: 'Please sign in again.' }
  if (draft.version !== seen) return { error: refusedWords.moved }
  const live = await liveKlaviyoClient(
    db,
    context.tenantId,
    process.env,
    pushCallMs
  )
  if ('error' in live)
    return {
      error:
        live.error === 'Klaviyo is not connected live.'
          ? 'Connect your own Klaviyo first. This is sample data.'
          : live.error
    }
  let jobs
  if (restores) {
    const { back } = await readPushes(db, context.tenantId, flow)
    if (back?.push.id !== restores) return { error: reload }
    jobs = jobsBack(back.items)
  } else {
    const view = await flowView(context, flow)
    if (view.state !== 'ready')
      return { error: 'Klaviyo did not give this flow just now. Try again.' }
    const now = toPush(view.flow, draft.changes)
    if (now.map((c) => c.id).join(',') !== checked) {
      revalidatePath(editHref(flow))
      return {
        error:
          'This flow changed in Klaviyo in the meantime. Nothing was changed. Look at your changes again.'
      }
    }
    jobs = jobsOf(view.flow, draft.changes)
  }
  if (!jobs.length) return { error: 'There is nothing to push.' }
  const begun = await beginPush(db, context.tenantId, flow, seen, restores)
  if ('refused' in begun)
    return {
      error:
        begun.refused === 'failed'
          ? 'The push could not start. Nothing was changed.'
          : refusedWords[begun.refused]
    }
  const result = await pushLiveFlow({
    flowId: flow,
    jobs,
    // What the owner left out was not wanted; what failed can be tried again.
    leftOver: restores
      ? null
      : (done) =>
          jobs.every((j) => j.changes.every((c) => done.has(c)))
            ? []
            : draft.changes.filter((c) => !done.has(c.id)),
    client: live.client,
    ports: pushPorts(service, context.tenantId, begun.id, context.userId),
    moved: (place) =>
      restores
        ? `The ${place} was changed in Klaviyo after this push, so GROS cannot put the old version back. Change it in Klaviyo.`
        : `The ${place} changed in Klaviyo in the meantime. Nothing was changed. Look at your changes again.`
  })
  // Also after a refusal: what GROS remembered of the flow may be old.
  await forgetFlows(context.tenantId)
  revalidatePath('/journey', 'layout')
  if (result.state === 'refused') return { error: result.note }
  redirect(editHref(flow))
}

export async function pushLive(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const parsed = liveForm.safeParse(Object.fromEntries(form))
  return parsed.success
    ? push(parsed.data.flow, parsed.data.seen, null, parsed.data.changes)
    : { error: reload }
}

export async function putOldBack(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const parsed = restoreForm.safeParse(Object.fromEntries(form))
  return parsed.success
    ? push(parsed.data.flow, parsed.data.seen, parsed.data.push, null)
    : { error: reload }
}
