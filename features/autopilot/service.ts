import 'server-only'
import { z } from 'zod'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { campaignMode } from '@/features/campaign-workspace/delivery-store'
import { setupRowSchema } from '@/features/campaign-workspace/setup-contract'
import { setupTable } from '@/features/campaign-workspace/setup-store'
import { draftCreationEnabled } from '@/features/gros/work-worker'
import { runSchema } from './contracts'
import { waitingDrafts } from './drafts'
import { readItems, upcomingCards } from './gather'
import { autopilotRpc, autopilotTable, type AutopilotDb } from './store'
import { autopilotView, type AutopilotView } from './view'

/** The draft on his screen, so another one never takes its place. */
const current = z.string().min(1).max(120).optional()
export const autopilotRequest = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('read'), current }),
  z.strictObject({
    op: z.literal('answer'),
    card: z.string().min(1).max(120),
    title: z.string().trim().min(1).max(200),
    /** null takes the answer back. */
    choice: z.enum(['final', 'keep', 'gros']).nullable(),
    wish: z.string().trim().max(400).optional(),
    /** The version he read, for "final". */
    seen: z.string().max(64).optional(),
    current
  }),
  z.strictObject({ op: z.literal('finish'), current }),
  z.strictObject({ op: z.literal('stop'), item: z.uuid(), current })
])
export class AutopilotFailure extends Error {
  constructor(
    message: string,
    public status = 409
  ) {
    super(message)
  }
}

function refused(
  error: { code?: string; details?: string | null } | null
): void {
  if (!error) return
  if (error.code === '23514')
    throw new AutopilotFailure(
      'This is not a finished email yet, so it cannot go out. Keep the idea and I finish it.'
    )
  if (error.code === 'PT409')
    throw new AutopilotFailure(
      error.details === 'busy'
        ? 'This campaign is already on its way to Klaviyo. Open it to pull it back.'
        : error.details === 'used'
          ? 'I already use this idea in the plan. Stop that campaign instead.'
          : error.details === 'version'
            ? 'This email changed while you read it. Read it again, then answer.'
            : 'Something changed. Look again, then answer.'
    )
  throw new AutopilotFailure('Your answer was not saved. Try again.', 503)
}

/** null: this store, or this person, has no Autopilot to show. */
export async function readAutopilot(
  db: AutopilotDb,
  context: Pick<
    ClientRequestContext,
    'tenantId' | 'userId' | 'timezone' | 'tenantRole'
  >,
  onScreen?: string
): Promise<AutopilotView | null> {
  if (context.tenantRole !== 'owner') return null
  const mode = await campaignMode(db, context.tenantId)
  if (mode.mode !== 'autopilot' || mode.actor_id !== context.userId) return null
  // Read before the drafts: a newer draft then no longer fits its version.
  const versions = z.record(z.string(), z.string()).safeParse(
    (
      await autopilotRpc(db)('autopilot_draft_versions', {
        t: context.tenantId
      })
    ).data
  )
  const [run, items, { today, view }] = await Promise.all([
    autopilotTable(db, 'autopilot_runs')
      .select('*')
      .eq('tenant_id', context.tenantId)
      .maybeSingle(),
    readItems(db, context.tenantId),
    upcomingCards(db, context)
  ])
  if (run.error) throw new Error('autopilot_unreadable')
  if (!run.data) return null
  const { state, study, problem } = runSchema.parse(run.data)
  const shown = autopilotView({
    state,
    study,
    problem,
    cards: view.cards,
    items,
    today,
    sendingOff: !draftCreationEnabled(),
    versions: versions.success ? versions.data : {},
    current: onScreen
  })
  const { draft } = shown
  if (
    draft?.channel === 'email_text' &&
    draft.href.startsWith('/plan/email/')
  ) {
    const made = await setupTable(db)
      .select('*')
      .eq('tenant_id', context.tenantId)
      .eq('actor_id', context.userId)
      .contains('result', { jobs: [{ id: draft.id }] })
      .maybeSingle()
    const setup = setupRowSchema.safeParse(made.data)
    if (setup.success && setup.data.input.mode === 'single')
      draft.setup = {
        ...setup.data.input,
        // He may have moved it on the calendar.
        date: draft.date ?? setup.data.input.date,
        time: draft.time ?? setup.data.input.time
      }
  }
  return shown
}

/** The owner's answers. `kick` starts the worker for his own store. */
export async function autopilotRequestService(
  raw: unknown,
  context: ClientRequestContext,
  db: AutopilotDb,
  kick: () => void
) {
  const x = autopilotRequest.parse(raw)
  if (context.tenantRole !== 'owner')
    throw new AutopilotFailure('Only the workspace owner runs Autopilot.', 403)
  const t = context.tenantId
  const rpc = autopilotRpc(db)
  if (x.op === 'answer') {
    refused(
      (
        await rpc('answer_autopilot_draft', {
          t,
          card: x.card,
          choice: x.choice,
          name: x.title,
          wish: x.wish,
          seen: x.seen
        })
      ).error
    )
    if (x.choice === 'keep') kick()
  }
  if (x.op === 'finish') {
    const [items, { today, view }] = await Promise.all([
      readItems(db, t),
      upcomingCards(db, context)
    ])
    refused(
      (
        await rpc('finish_autopilot_review', {
          t,
          rest: waitingDrafts(view.cards, items, today).map((c) => ({
            card: c.id,
            title: Array.from(c.setupTitle ?? c.title)
              .slice(0, 200)
              .join('')
          }))
        })
      ).error
    )
    kick()
  }
  if (x.op === 'stop')
    refused((await rpc('stop_autopilot_item', { t, item: x.item })).error)
  // An answer he takes back is asked again at once.
  const next = x.op === 'answer' && !x.choice ? x.card : x.current
  return { autopilot: await readAutopilot(db, context, next) }
}
