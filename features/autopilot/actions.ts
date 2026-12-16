'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionResult } from '@/components/gros/action'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { parseDates } from './rules'

type Rpc = {
  rpc(
    fn: string,
    args: Record<string, unknown>
  ): PromiseLike<{ data: unknown; error: { code?: string } | null }>
}

const ownerOnly = 'Only this workspace’s owner can change the autopilot.'

async function ownerSession() {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner') return { error: ownerOnly } as const
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' } as const
  return { context, db: db as unknown as Rpc } as const
}

const refresh = () => {
  revalidatePath('/plan')
  revalidatePath('/settings')
}

const rulesForm = z.object({
  run: z.enum(['on', 'off']),
  sends: z.enum(['', '2', '3', '4'], {
    error: 'Choose 2, 3 or 4 emails a week, or let GROS follow your rhythm.'
  }),
  weekdays: z
    .array(z.coerce.number().int().min(0).max(6))
    .max(6, 'Keep at least one day of the week for emails.'),
  dates: z.string().max(2000, 'Use fewer no-email dates.'),
  revision: z.coerce.number().int().min(0).max(1_000_000_000)
})

/**
 * "Run my emails" and its rules (AUD-AUTO-001): the switch, emails per
 * week and no-email days, saved together by the owner.
 */
export async function saveAutopilot(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const session = await ownerSession()
  if ('error' in session) return { error: session.error }
  const parsed = rulesForm.safeParse({
    run: form.get('run') === 'on' ? 'on' : 'off',
    sends: form.get('sends') ?? '',
    weekdays: form.getAll('weekday'),
    dates: form.get('dates') ?? '',
    revision: form.get('revision')
  })
  if (!parsed.success)
    return { error: parsed.error.issues[0]?.message ?? 'Check the rules.' }
  const dates = parseDates(parsed.data.dates)
  if ('error' in dates) return { error: dates.error }
  const run = parsed.data.run === 'on'
  const { error } = await session.db.rpc('save_campaign_autopilot', {
    t: session.context.tenantId,
    run_emails: run,
    sends: parsed.data.sends ? Number(parsed.data.sends) : null,
    weekdays: [...new Set(parsed.data.weekdays)],
    dates: dates.dates,
    expected_revision: parsed.data.revision
  })
  if (error) {
    if (error.code === 'PT409')
      return {
        error:
          'These rules changed in another window. Reload the page, then try again.'
      }
    if (error.code === '42501') return { error: ownerOnly }
    if (error.code === '22023')
      return {
        error:
          'Check the rules: 2 to 4 emails a week, at least one email day, dates within a year.'
      }
    return { error: 'We could not save the rules. Nothing was changed.' }
  }
  refresh()
  return {
    message: run
      ? 'Saved. GROS runs your emails: it plans the next 15 days by itself, within these rules.'
      : 'Saved. GROS plans only when you click Plan next 15 days.'
  }
}

/** One tap: pause or resume the autopilot. */
export async function pauseAutopilot(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const session = await ownerSession()
  if ('error' in session) return { error: session.error }
  const pause = form.get('pause') !== 'false'
  const { error } = await session.db.rpc('pause_campaign_autopilot', {
    t: session.context.tenantId,
    pause
  })
  if (error) {
    if (error.code === 'PT409')
      return { error: 'Run my emails is off, so there is nothing to pause.' }
    if (error.code === '42501') return { error: ownerOnly }
    return { error: 'We could not change it. Try again.' }
  }
  refresh()
  return {
    message: pause
      ? 'Paused. GROS starts nothing on its own until you resume.'
      : 'Resumed. GROS runs your emails again.'
  }
}
