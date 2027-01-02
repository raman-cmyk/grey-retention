'use server'

import type { Route } from 'next'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import type { ActionResult } from '@/components/gros/action'
import { runAgent } from '@/features/agents/runtime'
import {
  SupabaseMemoryStore,
  SupabaseRunLog
} from '@/features/agents/supabase-stores'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { chatAi, claudeChatEnv } from '@/features/ai/chat'
import { fits } from '@/features/ai/chat-rules'
import { aiSetup } from '@/features/ai/setup'
import { requireRequestContext } from '@/features/auth/application/request-context'
import {
  builtFlow,
  builtStore,
  journeyTurnOnOn
} from '@/features/journey/built'
import { forgetFlows } from '@/features/journey/read'
import { saveProblem } from '@/features/journey/save'
import { sendingCallMs } from '@/features/journey/sending'
import { untyped } from '@/features/popups/data'
import { liveKlaviyoClient } from '@/features/popups/lists'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { changeOf, versionB, type FlowChangeB } from './change'
import { keptIdeas, testChoices } from './choices'
import { flowMinGoals, flowMinPeople } from './fair'
import { testHref } from './flow-tests'
import { choiceOf, ideasFrom, optionsFor, withUnread } from './ideas'
import { ideasOutput, testIdeasAgent } from './ideas-agent'
import { keepSide } from './keep'
import { maxWeeks } from './places'
import { partOf, readPlaces } from './places-read'
import { readAbTests } from './read'
import { codesProblem, flowCodes, flowTestRows, recordKept } from './store'

const ownerOnly = 'Only the workspace owner can do this.'
const reload = 'Reload the page and try again.'
const testsHref: Route = '/tests'

async function owner() {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner') return { error: ownerOnly }
  const db = await createClient()
  const service = createServiceClient()
  if (!db || !service || process.env.AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' }
  return { context, db, service }
}

const newForm = z.object({
  flow: z.uuid(),
  kind: z.enum(['offer', 'subject']),
  /** The code of version B. */
  code: z.string().max(40).optional(),
  subject: z.string().max(400).optional(),
  preview: z.string().max(400).optional()
})

/** The owner's new test for a flow that is not in Klaviyo yet. */
export async function makeFlowTest(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const who = await owner()
  if ('error' in who) return who
  const parsed = newForm.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: reload }
  const { context, db, service } = who
  const { flow: id, kind, code, subject, preview } = parsed.data
  const [flow, store] = await Promise.all([
    builtFlow(db, context.tenantId, id),
    builtStore(db, context.tenantId)
  ])
  if (!flow) return { error: reload }
  let change: FlowChangeB | null
  if (kind === 'offer') {
    const codes = await flowCodes(service, context.tenantId)
    const choice = choiceOf(flow, codes)
    // Both codes come from the store's own list, never from the page.
    change = choice.offers.find((o) => o.to.code === code) ?? null
    if (!change)
      return { error: choice.noOffer ?? 'Choose the offer of version B.' }
  } else {
    change = changeOf('subject', {
      subject: subject ?? '',
      preview: preview ?? '',
      was:
        flow.emails
          .find((e) => e.channel !== 'text')
          ?.subject?.trim()
          .slice(0, 300) ?? ''
    })
    if (!change)
      return {
        error: 'Write a subject of 3 to 150 characters, without { } or < >.'
      }
  }
  const made = versionB(flow.emails, change)
  if ('problem' in made) return { error: made.problem }
  // The same checks as the save, so a test that cannot be saved never starts.
  if (flow.ready === flow.emails.length) {
    const cannot = saveProblem({ ...flow, emails: made.messages }, store)
    if (cannot && !saveProblem(flow, store)) return { error: cannot }
  }
  const { kind: testKind, ...rest } = change
  const { data, error } = await untyped(db).rpc('set_flow_ab_test', {
    t: context.tenantId,
    flow: id,
    test_kind: testKind,
    test_change: rest
  })
  if (error || typeof data !== 'string')
    return {
      error:
        error?.message === 'This flow was deleted'
          ? 'This flow was deleted.'
          : error?.code === 'PT409'
            ? 'This flow is already in Klaviyo. GROS can only add a test before that.'
            : error?.code === '42501'
              ? ownerOnly
              : 'The test could not be made. Try again.'
    }
  revalidatePath(testsHref)
  revalidatePath(`/journey/built/${id}`)
  redirect(testHref(data) as Route)
}

const testForm = z.object({ test: z.uuid() })

export async function removeFlowTest(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const who = await owner()
  if ('error' in who) return who
  const parsed = testForm.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: reload }
  const { error } = await untyped(who.db).rpc('remove_flow_ab_test', {
    t: who.context.tenantId,
    test: parsed.data.test
  })
  if (error)
    return {
      error:
        error.code === 'PT409'
          ? 'This test is already in Klaviyo with its flow.'
          : 'The test could not be removed. Try again.'
    }
  revalidatePath(testsHref)
  revalidatePath('/journey')
  redirect(testsHref)
}

const keepForm = testForm.extend({ side: z.enum(['a', 'b']) })

/** Everyone gets one version from now on, in the owner's own Klaviyo. */
export async function keepFlowTestSide(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  if (!journeyTurnOnOn()) {
    await requireRequestContext('client')
    return { error: 'Changing flows from GROS is not switched on yet.' }
  }
  const who = await owner()
  if ('error' in who) return who
  const parsed = keepForm.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: reload }
  const { context, db, service } = who
  const { test: id, side } = parsed.data
  const [test] = await flowTestRows(db, context.tenantId, { id }).catch(
    () => []
  )
  const flow = test && (await builtFlow(db, context.tenantId, test.flow_id))
  const klaviyoFlow =
    flow?.save?.state === 'saved' ? flow.save.klaviyoFlow : null
  if (!test || !klaviyoFlow) return { error: reload }
  // A code that ended since would leave everyone without a discount.
  if (test.change.kind === 'offer') {
    const chosen = side === 'a' ? test.change.from : test.change.to
    const problem = codesProblem(
      { kind: 'offer', from: chosen, to: chosen },
      await flowCodes(service, context.tenantId)
    )
    if (problem)
      return {
        error: `The code ${chosen.code} ended, changed, or is above your max discount. Nothing was changed.`
      }
  }
  const live = await liveKlaviyoClient(
    db,
    context.tenantId,
    process.env,
    sendingCallMs
  )
  if ('error' in live) return { error: live.error }
  const result = await keepSide(live.client, klaviyoFlow, side)
  if (result.state !== 'kept') return { error: result.note }
  const recorded = await recordKept(
    service,
    context.tenantId,
    id,
    side,
    context.userId
  )
  await forgetFlows(context.tenantId)
  revalidatePath(testsHref)
  revalidatePath(testHref(id))
  return recorded
    ? {
        message: `Everyone new gets version ${side.toUpperCase()} now. People already in the flow finish theirs.`
      }
    : {
        error:
          'Klaviyo made the change, but GROS could not write it down. Click again.'
      }
}

/** The whole answer, its second try included. */
const ideasMs = 60_000
/** All of it, under the page's `maxDuration`. */
const wholeMs = 110_000

/** The owner's "Find the best test": the tests most likely to sell more. */
export async function findTestIdeas(): Promise<ActionResult> {
  const who = await owner()
  if ('error' in who) return who
  const until = Date.now() + wholeMs
  const { context, db, service } = who
  const setup = aiSetup('plan')
  if (!claudeChatEnv() && (!setup.ready || setup.provider === 'fake'))
    return { error: 'The AI is not connected right now.' }
  try {
    const [drafts, { tests }, codes] = await Promise.all([
      testChoices(db, context.tenantId).catch(() => null),
      readAbTests(context, db),
      flowCodes(service, context.tenantId)
    ])
    const { options, missing } = await readPlaces(
      context,
      db,
      drafts?.open ?? [],
      codes
    )
    const holes = [
      ...missing,
      ...(drafts ? [] : ['new flows']),
      ...(codes ? [] : ['discount codes'])
    ]
    const unread = holes.length
      ? `GROS could not read all of your ${new Intl.ListFormat('en').format(holes)} right now.`
      : null
    if (!options.length)
      return unread
        ? { error: `${unread} Try again in a minute.` }
        : {
            message: `Nothing to test yet. A fair test needs about ${flowMinPeople * 2} people and ${flowMinGoals} orders or clicks in ${maxWeeks} weeks.`
          }
    const { input, meant } = optionsFor(options, tests)
    // The reads took too long: better said than cut off in the middle.
    const aiMs = Math.min(ideasMs, until - Date.now())
    if (aiMs < 20_000)
      return { error: 'Klaviyo is slow right now. Try again in a minute.' }
    const result = await runAgent(testIdeasAgent, input, {
      tenantId: context.tenantId,
      industry: null,
      callerKey: `ab-tests:${context.tenantId}`,
      memory: new SupabaseMemoryStore(service),
      log: new SupabaseRunLog(service),
      ai: (call) =>
        chatAi(call, {
          ledger: new SupabaseBudgetLedger(service),
          timeoutMs: aiMs,
          check: fits(ideasOutput)
        })
    })
    if (!result.ok || result.provider === 'fake')
      return {
        error:
          !result.ok && result.code === 'cap_reached'
            ? 'There are not enough GROS credits for this right now.'
            : 'GROS could not finish this. Try again.'
      }
    const ideas = ideasFrom(result.output, meant)
    // Every idea was dropped: the ones shown now are better than none.
    if (!ideas.length && result.output.ideas.length)
      return { error: 'GROS could not finish this. Try again.' }
    const now = withUnread(
      ideas,
      unread ? ((await keptIdeas(db, context.tenantId))?.ideas ?? []) : [],
      [
        ...missing.map((part) => partOf[part]),
        ...(drafts ? [] : ['draft' as const])
      ]
    )
    // Nothing new, and not everything was read: what is kept stays.
    if (unread && !ideas.length) return { error: `${unread} Try again soon.` }
    const saved = await untyped(service).rpc('save_ab_test_ideas', {
      t: context.tenantId,
      new_ideas: now,
      actor: context.userId
    })
    if (saved.error) return { error: 'GROS could not finish this. Try again.' }
    revalidatePath(testsHref)
    return unread
      ? { message: `${unread} Look again later for the rest.` }
      : ideas.length
        ? {}
        : { message: 'GROS found no test worth running right now.' }
  } catch {
    return { error: 'GROS could not finish this. Try again.' }
  }
}
