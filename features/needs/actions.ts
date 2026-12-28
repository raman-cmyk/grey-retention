'use server'
import { revalidatePath } from 'next/cache'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { untyped } from '@/features/popups/data'
import { getServerEnvironment } from '@/lib/env/server'
import { logger } from '@/lib/logger'
import { createServiceClient } from '@/lib/supabase/service'
import { checkNeeds } from './check'
import { needsSummary } from './registry'

export type CheckNeedsResult =
  { ok: true; message: string } | { ok: false; error: string }

/** The shortest time between two checks. */
const againMs = 30_000
const refuse = (error: string): CheckNeedsResult => ({ ok: false, error })

/**
 * "Check now" on What GROS needs. The workspace comes from the session,
 * never from the browser; the service client then reads and saves only it.
 */
export async function checkNeedsNow(): Promise<CheckNeedsResult> {
  const context = await requireRequestContext('client')
  if (!['owner', 'admin'].includes(context.tenantRole))
    return refuse('Only the owner or an admin can check this.')
  if (getServerEnvironment().AUTH_MODE === 'demo')
    return refuse('Please sign in again.')
  const failed = 'GROS could not check just now. Try again in a minute.'
  const service = createServiceClient()
  if (!service) return refuse(failed)
  try {
    const last = await untyped(service)
      .from('brand_need_checks')
      .select('checked_at')
      .eq('tenant_id', context.tenantId)
      .maybeSingle()
    if (last.error) throw last.error
    const at = Date.parse(String(last.data?.checked_at ?? ''))
    if (Number.isFinite(at) && Date.now() - at < againMs)
      return refuse('GROS just checked. Wait half a minute, then try again.')
    const { needs } = await checkNeeds(service, context.tenantId)
    revalidatePath('/brand/needs')
    revalidatePath('/home')
    const unread = needs.filter((need) => need.unread).length
    if (unread)
      return {
        ok: true,
        message: `Checked. ${unread} could not be read just now.`
      }
    const waiting = needsSummary(needs).left.filter(
      (need) => need.state === 'needs_you'
    ).length
    return {
      ok: true,
      message: waiting
        ? `Checked. ${waiting} ${waiting === 1 ? 'needs' : 'need'} you.`
        : 'Checked. Nothing needs you.'
    }
  } catch (error) {
    logger.warn('needs.check_now_failed', {
      code: String((error as { code?: unknown } | null)?.code ?? 'check_failed')
    })
    return refuse(failed)
  }
}
