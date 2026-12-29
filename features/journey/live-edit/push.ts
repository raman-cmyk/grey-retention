import 'server-only'
import { z } from 'zod'
import { klaviyoWritesUnlocked } from '@/lib/env/server'
import { logger } from '@/lib/logger'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import { createTemplate, templateParts } from '@/lib/providers/klaviyo/drafts'
import {
  delayOf,
  flowStepOf,
  flowStepPath,
  isTest,
  mainVersion,
  restOf,
  stepNow,
  type FlowStep,
  type StepChange
} from '@/lib/providers/klaviyo/flow-step'
import { readFlowEmailBody } from '@/lib/providers/klaviyo/history'
import type { FlowDefinition } from '@/lib/providers/klaviyo/flow-definitions'
import { patiently } from '../same-place'
import { scopeWords } from '../save'
import { readFlowNow } from '../sending'
import { toPush, type LiveChange } from './draft'
import { editEmail, EditRefused, piecesOf, type EmailEdit } from './email-edit'

/**
 * FLOW-EDIT-001: the owner's Push of the changes to a flow that is in their
 * Klaviyo, and putting the old version back. It runs inside the click.
 *
 * Everything is read and prepared first; one thing that does not fit stops
 * the push with nothing changed. Then one step at a time: what the step was
 * is recorded, the change is asked for once, and the step is read again. A
 * step counts as changed only when Klaviyo shows it. Nothing here adds,
 * removes or connects steps, or touches who gets the flow.
 */
export const pushCallMs = 12_000
export const pushBudgetMs = 75_000

const saved = z.object({
  status: z.enum(['draft', 'live', 'manual', 'disabled']).optional(),
  subject: z.string().nullable().optional(),
  preview: z.string().nullable().optional(),
  body: z.string().nullable().optional(),
  delay: z
    .object({
      unit: z.enum(['days', 'hours', 'minutes']),
      value: z.number(),
      secondary: z.number().nullable()
    })
    .optional(),
  /** The template the email had, and its design. */
  template: z
    .object({ id: z.string(), html: z.string(), text: z.string().nullable() })
    .optional()
})
type Saved = z.infer<typeof saved>
const pushItem = z.object({
  step: z.string(),
  place: z.string(),
  labels: z.array(z.string()),
  /** The changes of the draft this step carries. */
  changes: z.array(z.string()),
  before: saved,
  after: saved,
  /** Klaviyo's test of versions ended for it; a test cannot be put back. */
  ended: z.boolean().optional(),
  /** Klaviyo shows something else of the step changed too. */
  other: z.boolean().optional(),
  /**
   * waiting: not asked yet; asked: Klaviyo was asked, no answer seen; done:
   * Klaviyo shows it; no: Klaviyo still has it as it was.
   */
  state: z.enum(['waiting', 'asked', 'done', 'no'])
})
export type PushItem = z.infer<typeof pushItem>
export const pushItems = z.array(pushItem)

export type PushPorts = {
  /** False: not recorded, so nothing may be asked. */
  record(
    state: 'pushing' | 'done' | 'partly' | 'refused',
    items: PushItem[],
    left: LiveChange[] | null,
    /** What went wrong, in the owner's words. */
    note: string
  ): Promise<boolean>
}
export type PushResult =
  | { state: 'done'; items: PushItem[] }
  | { state: 'partly'; items: PushItem[]; note: string }
  /** Nothing was changed. */
  | { state: 'refused'; note: string }

/** What one step has to become, and what it has to be now. */
type Job = {
  step: string
  place: string
  labels: string[]
  changes: string[]
  want: Omit<StepChange, 'templateId'>
  from: {
    status?: string
    subject?: string | null
    preview?: string | null
    body?: string | null
    minutes?: number
    template?: string
  }
  /** Putting back: a field may also be the old one already. */
  or?: Job['from']
  design?:
    | { edits: EmailEdit[] }
    | {
        put: NonNullable<Saved['template']>
        /** The design the push made: an edit in Klaviyo since stays. */
        made: string | null
      }
}

class Stop extends Error {
  constructor(readonly note: string) {
    super(note)
  }
}
const kindOf = (error: unknown) =>
  error instanceof KlaviyoError ? error.kind : null
/** Klaviyo said no before it looked at the change. */
const sureNo = new Set([
  'missing_scope',
  'bad_key',
  'write_locked',
  'rate_limited'
])

export const lockedWords =
  'Changing Klaviyo from GROS is switched off, so this cannot go live yet. Your changes are kept here.'
function failureWords(error: unknown): string {
  const e = error instanceof KlaviyoError ? error : null
  switch (e?.kind) {
    case 'write_locked':
      return lockedWords
    case 'bad_key':
      return 'Your Klaviyo key no longer works. Connect Klaviyo again.'
    case 'missing_scope':
      return `Your Klaviyo key is not allowed to do this. ${scopeWords(e.details.scope)}GROS needs read and write permission for Flows and for Templates.`
    case 'rate_limited':
    case 'unavailable':
      return 'Klaviyo is busy and did not answer. Try again in a minute.'
    case 'rejected':
      return 'Klaviyo said no to this change.'
    default:
      return 'GROS could not read Klaviyo’s answer. Try again in a minute.'
  }
}

/** Klaviyo trims and shortens what the screens read; compare the same way. */
const same = (
  a: string | null | undefined,
  b: string | null | undefined,
  max: number
) =>
  ((a ?? '').trim().slice(0, max) || null) ===
  ((b ?? '').trim().slice(0, max) || null)

/** Each field is what the change started from, or what it goes back to. */
function fits(step: FlowStep, from: Job['from'], or: Job['from'] = {}) {
  const now = stepNow(step)
  const text = (key: 'subject' | 'preview' | 'body', max: number) =>
    from[key] === undefined ||
    same(now[key], from[key], max) ||
    (or[key] !== undefined && same(now[key], or[key], max))
  const exact = (it: unknown, a: unknown, b: unknown) =>
    a === undefined || it === a || (b !== undefined && it === b)
  return (
    exact(now.status, from.status, or.status) &&
    text('subject', 300) &&
    text('preview', 300) &&
    text('body', 2000) &&
    exact(now.minutes, from.minutes, or.minutes) &&
    exact(now.templateId, from.template, or.template)
  )
}

/** The draft's changes that count, one job a step. */
export function jobsOf(flow: FlowDefinition, changes: LiveChange[]): Job[] {
  const jobs = new Map<string, Job>()
  for (const c of toPush(flow, changes)) {
    const job: Job = jobs.get(c.step) ?? {
      step: c.step,
      place: c.place,
      labels: [],
      changes: [],
      want: {},
      from: {}
    }
    jobs.set(c.step, job)
    job.labels.push(c.label)
    job.changes.push(c.id)
    const { what } = c
    if (what.kind === 'email') {
      job.from.template = what.template
      const edits = job.design && 'edits' in job.design ? job.design.edits : []
      job.design = { edits: [...edits, ...what.edits] }
    } else if (what.kind === 'wait') {
      job.from.minutes = what.from
      job.want.delay = delayOf(what.to)
    } else if (what.kind === 'status') {
      job.from.status = what.from
      job.want.status = what.to
    } else {
      job.from[what.kind] = what.from
      job.want[what.kind] = what.to
    }
  }
  return [...jobs.values()]
}

const minutesOf = (d: NonNullable<Saved['delay']>) =>
  d.unit === 'days'
    ? d.value * 1440 + (d.secondary ?? 0) * 60
    : d.unit === 'hours'
      ? d.value * 60 + (d.secondary ?? 0)
      : d.value
const fromOf = (it: Saved): Job['from'] => ({
  ...(it.status ? { status: it.status } : {}),
  ...(it.subject !== undefined ? { subject: it.subject } : {}),
  ...(it.preview !== undefined ? { preview: it.preview } : {}),
  ...(it.body !== undefined ? { body: it.body } : {}),
  ...(it.delay ? { minutes: minutesOf(it.delay) } : {}),
  ...(it.template ? { template: it.template.id } : {})
})
/** What a push changed, the other way round. */
export function jobsBack(items: PushItem[]): Job[] {
  return items
    .filter((i) => i.state === 'done' || i.state === 'asked')
    .reverse()
    .map(({ step, place, before, after }): Job => ({
      step,
      place,
      labels: ['The old version'],
      changes: [],
      want: {
        ...(before.status ? { status: before.status } : {}),
        ...(before.subject !== undefined
          ? { subject: before.subject ?? '' }
          : {}),
        ...(before.preview !== undefined
          ? { preview: before.preview ?? '' }
          : {}),
        ...(before.body !== undefined ? { body: before.body ?? '' } : {}),
        ...(before.delay ? { delay: before.delay } : {})
      },
      from: fromOf(after),
      or: fromOf(before),
      ...(before.template
        ? {
            design: {
              put: before.template,
              made: after.template?.html ?? null
            }
          }
        : {})
    }))
}

/**
 * The design a step sends: by its template, or by the message when Klaviyo
 * does not give that template (FLOW-EMAIL-001). Null: it gives neither.
 */
async function designOf(client: KlaviyoClient, step: FlowStep) {
  const { templateId, messageId } = stepNow(step)
  const design = templateId ? await templateParts(client, templateId) : null
  if (design || !messageId) return design
  try {
    const body = await readFlowEmailBody(client, { messageId })
    return body.truncated ? null : { html: body.html, text: body.text }
  } catch (error) {
    if (kindOf(error) === 'rejected') return null
    throw error
  }
}

const flat = (html: string) => html.replace(/\s+/g, '')
/** The same email to a reader, however Klaviyo stored its source. */
const reads = (html: string) => {
  const { words, pictures, links } = piecesOf(html)
  return JSON.stringify([
    words.map((w) => w.text),
    pictures.map((p) => p.from),
    links.map((l) => l.to)
  ])
}
/** Everything asked for is in what Klaviyo gives back. */
function arrived(step: FlowStep, change: StepChange): boolean {
  const now = stepNow(step)
  return (
    (change.status === undefined || now.status === change.status) &&
    (change.subject === undefined || same(now.subject, change.subject, 5000)) &&
    (change.preview === undefined || same(now.preview, change.preview, 5000)) &&
    (change.body === undefined || same(now.body, change.body, 5000)) &&
    (change.delay === undefined || now.minutes === minutesOf(change.delay))
  )
}

export async function pushLiveFlow(input: {
  flowId: string
  jobs: Job[]
  /** What the draft holds when every one of `done` changes is out of it. */
  leftOver: ((done: Set<string>) => LiveChange[]) | null
  client: KlaviyoClient
  ports: PushPorts
  /** The words for a step that is no longer what the change started from. */
  moved: (place: string) => string
  now?: () => number
  budgetMs?: number
}): Promise<PushResult> {
  const { flowId, jobs, client, ports } = input
  const now = input.now ?? Date.now
  const until = now() + (input.budgetMs ?? pushBudgetMs)
  const items: PushItem[] = []
  const refused = async (note: string): Promise<PushResult> => {
    await ports.record('refused', [], null, note).catch(() => false)
    return { state: 'refused', note }
  }
  const change = client.changeFlowStep?.bind(client)
  const endTest = client.endFlowTest?.bind(client)
  // Locked: nothing is read for a change that cannot be made.
  if (!klaviyoWritesUnlocked()) return refused(lockedWords)
  if (!change || !endTest) return refused('Klaviyo is not connected live.')
  if (!jobs.length) return refused('There is nothing to push.')
  const room = (calls = 1) => {
    if (until - now() < calls * 2_000 + pushCallMs)
      throw new Stop('Klaviyo is taking a while.')
  }
  const ask = <T>(call: () => Promise<T>) => patiently(call, room)
  const read = async (id: string) =>
    flowStepOf(await client.get(flowStepPath(id), 'flows:read'), id)

  type Ready = {
    job: Job
    outer: FlowStep
    /** The new design, for a template that has to be made. */
    html: { source: string; text?: string } | null
    /** A template Klaviyo still has, unchanged. */
    reuse: string | null
    ends: string | null
    /** The design of `reuse`. */
    old: string | null
  }
  const ready: Ready[] = []
  try {
    room()
    const flow = await ask(() => readFlowNow(client, flowId))
    if (flow === 'gone') return refused('Klaviyo no longer has this flow.')
    if (flow.archived)
      return refused(
        'This flow is archived in Klaviyo. Restore it there first.'
      )
    for (const job of jobs) {
      room()
      const outer = await ask(() => read(job.step))
      const at = stepNow(outer)
      if (!fits(outer, job.from, job.or)) return refused(input.moved(job.place))
      const content =
        job.want.subject !== undefined ||
        job.want.preview !== undefined ||
        job.want.body !== undefined ||
        !!job.design
      const before: Saved = {
        ...(job.want.status ? { status: at.status } : {}),
        ...(job.want.subject !== undefined ? { subject: at.subject } : {}),
        ...(job.want.preview !== undefined ? { preview: at.preview } : {}),
        ...(job.want.body !== undefined ? { body: at.body } : {}),
        ...(job.want.delay && at.delay ? { delay: at.delay } : {})
      }
      const r: Ready = {
        job,
        outer,
        html: null,
        reuse: null,
        ends: null,
        old: null
      }
      if (content && isTest(outer)) {
        if (!at.messageStep)
          return refused(
            `GROS cannot see which version of the ${job.place} is the main one. Finish its test in Klaviyo first.`
          )
        if (at.testing) {
          r.ends = mainVersion(outer)
          if (!r.ends)
            return refused(
              `Klaviyo is testing versions of the ${job.place}, and GROS cannot see which one is the main one. Finish that test in Klaviyo first.`
            )
        }
      }
      if (job.design) {
        if (!at.templateId) return refused(input.moved(job.place))
        room()
        const template = at.templateId
        const design = await ask(() => designOf(client, outer))
        if (!design)
          return refused(`Klaviyo did not give the design of the ${job.place}.`)
        before.template = { id: template, ...design }
        if ('put' in job.design) {
          const { put: old, made } = job.design
          if (
            template !== old.id &&
            (!made || flat(made) !== flat(design.html))
          )
            return refused(input.moved(job.place))
          room()
          const there = await ask(() => templateParts(client, old.id))
          if (there && flat(there.html) === flat(old.html)) {
            r.reuse = old.id
            r.old = old.html
          } else
            r.html = {
              source: old.html,
              ...(old.text ? { text: old.text } : {})
            }
        } else
          try {
            r.html = { source: editEmail(design.html, job.design.edits) }
          } catch (error) {
            if (error instanceof EditRefused)
              return refused(input.moved(job.place))
            throw error
          }
      }
      ready.push(r)
      items.push({
        step: job.step,
        place: job.place,
        labels: job.labels,
        changes: job.changes,
        before,
        after: {},
        state: 'waiting'
      })
    }
    room(4)
  } catch (error) {
    const note =
      error instanceof Stop
        ? `${error.note} Try again in a minute.`
        : failureWords(error)
    logger.warn('journey.live_push_not_started', {
      flow: flowId,
      kind: kindOf(error) ?? 'unknown'
    })
    return refused(`${note} Nothing was changed.`)
  }

  let note = ''
  for (const [i, r] of ready.entries()) {
    const item = items[i]!
    const log = (event: string, error: unknown) => {
      const d = error instanceof KlaviyoError ? error.details : null
      logger.warn(event, {
        flow: flowId,
        step: item.step,
        kind: kindOf(error) ?? 'unknown',
        status: d?.status ?? null,
        code: d?.code ?? null,
        pointer: d?.pointer ?? null
      })
    }
    /** Klaviyo showed a part of this step changed. */
    let changed = false
    try {
      room(4)
      let template = r.reuse
      if (r.html) {
        const { source, text } = r.html
        // A template nobody uses sends nothing.
        template = await ask(() =>
          createTemplate(
            client,
            `GROS · ${item.place} · ${new Date(now()).toISOString().slice(0, 16)}`,
            source,
            text
          )
        )
      }
      const { status, ...rest } = r.job.want
      // Someone may have changed this step in Klaviyo since it was read.
      const outer = await ask(() => read(r.job.step))
      if (
        !fits(outer, r.job.from, r.job.or) ||
        restOf(outer, {}) !== restOf(r.outer, {})
      )
        throw new Stop('Someone changed it in Klaviyo just now.')
      // What a step was, and what it becomes, is on record before Klaviyo is
      // asked: it can be put back even when the server stops halfway.
      item.state = 'asked'
      item.after = {
        ...(status ? { status } : {}),
        ...(rest.subject !== undefined ? { subject: rest.subject } : {}),
        ...(rest.preview !== undefined ? { preview: rest.preview } : {}),
        ...(rest.body !== undefined ? { body: rest.body } : {}),
        ...(rest.delay ? { delay: rest.delay } : {}),
        ...(template
          ? {
              template: {
                id: template,
                html: r.html?.source ?? r.old ?? '',
                text: null
              }
            }
          : {})
      }
      if (
        !(await ports.record('pushing', items, null, '').catch(() => false))
      ) {
        item.state = 'waiting'
        throw new Stop('GROS could not keep the old version.')
      }
      const main = isTest(outer) ? stepNow(outer).messageStep : null
      if (r.ends) {
        const winner = r.ends
        item.ended = true
        await ask(() => endTest(outer, winner))
      }
      const content: StepChange = {
        ...rest,
        ...(template ? { templateId: template } : {})
      }
      // Inside a test the message is a step of its own, on or off is not.
      // The outer step holds the message too, so it is read again after it.
      const parts: [() => Promise<FlowStep>, StepChange][] =
        main && Object.keys(content).length
          ? [
              [
                async () => {
                  const inner = await ask(() => read(main))
                  if (
                    !fits(inner, { ...r.job.from, status: undefined }, r.job.or)
                  )
                    throw new Stop('Klaviyo’s test left other words here.')
                  return inner
                },
                content
              ],
              ...(status
                ? [
                    [() => ask(() => read(r.job.step)), { status }] as [
                      () => Promise<FlowStep>,
                      StepChange
                    ]
                  ]
                : [])
            ]
          : [[async () => outer, { ...content, ...(status ? { status } : {}) }]]
      for (const [get, want] of parts) {
        const step = await get()
        let failure: unknown = null
        try {
          await change(step, want)
        } catch (error) {
          log('journey.live_push_change_failed', error)
          failure = error
          if (sureNo.has(kindOf(error) ?? '')) throw error
        }
        // Whatever it answered, what Klaviyo shows now decides.
        const after = await patiently(
          () => read(step.id),
          () => {}
        ).catch((error: unknown) => {
          log('journey.live_push_not_read_back', error)
          return null
        })
        if (!after) throw new Stop('Klaviyo has not confirmed this change.')
        const takes = stepNow(after)
        const design =
          want.templateId === undefined ||
          takes.templateId === want.templateId ||
          (!!takes.templateId && takes.templateId !== stepNow(step).templateId)
        if (!arrived(after, want) || !design) {
          if (kindOf(failure) === 'rejected') throw failure
          throw new Stop('Klaviyo does not show this change.')
        }
        if (restOf(after, want) !== restOf(step, want)) {
          item.other = true
          logger.warn('journey.live_push_other_change', {
            flow: flowId,
            step: item.step
          })
        }
        let shown = ''
        if (want.templateId !== undefined) {
          const design = await ask(() => designOf(client, after))
          if (
            !design ||
            reads(design.html) !== reads(item.after.template!.html)
          )
            throw new Stop('Klaviyo does not show the new design.')
          shown = design.html
        }
        changed = true
        item.after = {
          ...item.after,
          ...(want.status ? { status: want.status } : {}),
          ...(want.subject !== undefined ? { subject: takes.subject } : {}),
          ...(want.preview !== undefined ? { preview: takes.preview } : {}),
          ...(want.body !== undefined ? { body: takes.body } : {}),
          ...(want.delay ? { delay: want.delay } : {}),
          ...(want.templateId !== undefined && takes.templateId
            ? { template: { id: takes.templateId, html: shown, text: null } }
            : {})
        }
      }
      item.state = 'done'
    } catch (error) {
      if (!(error instanceof Stop)) log('journey.live_push_failed', error)
      // Klaviyo's clear no left the step as it was; anything else is not known.
      item.state =
        item.state !== 'asked' ||
        (!item.ended &&
          !changed &&
          (sureNo.has(kindOf(error) ?? '') || kindOf(error) === 'rejected'))
          ? 'no'
          : 'asked'
      note = `${item.place === 'Flow' ? 'A step of the flow' : `The ${item.place}`}: ${error instanceof Stop ? error.note : failureWords(error)}`
      break
    }
  }
  // The steps after one that failed were not asked for.
  for (const item of items) if (item.state === 'waiting') item.state = 'no'
  const all = items.every((i) => i.state === 'done')
  const none = items.every((i) => i.state === 'no')
  const done = new Set(
    items.flatMap((i) => (i.state === 'done' ? i.changes : []))
  )
  const state = all ? 'done' : none ? 'refused' : 'partly'
  const recorded = await ports
    .record(state, items, input.leftOver ? input.leftOver(done) : null, note)
    .catch(() => false)
  if (!recorded)
    logger.warn('journey.live_push_not_recorded', { flow: flowId, state })
  if (state === 'done') return { state, items }
  if (state === 'refused')
    return { state, note: `${note} Nothing was changed.` }
  return { state, items, note }
}
