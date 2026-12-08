'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionResult } from '@/components/gros/action'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { setBrandHidden } from '@/features/brand/onboarding/suggested-competitors'
import { defaultBrandPresentation } from '@/lib/branding/presentation'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { onDemandEveryMinutes, writeBreakdownNow } from './breakdown-run'

/**
 * The brand's name, for the answer only: never trusted for anything and
 * never a reason to refuse the hide. Anything that is not text is dropped,
 * and a long name (a domain can be 253 characters) is cut to 120 whole
 * characters, so an emoji is never split.
 */
function answerName(value: unknown) {
  if (typeof value !== 'string') return undefined
  return Array.from(value.trim()).slice(0, 120).join('') || undefined
}

const hideForm = z.object({
  capture: z.uuid(),
  name: z.unknown().optional().transform(answerName)
})

/**
 * Hide a suggested brand (REAL-01a, the owner's rule of 16 November: the
 * owner can hide any brand). Owner only; the database checks again and
 * keeps the hide to this workspace. Hiding also stops following it.
 */
export async function hideBrand(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner')
    return { error: 'Only the workspace owner can hide a brand.' }
  const parsed = hideForm.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: 'Reload the page and try again.' }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' }
  try {
    await setBrandHidden(db, context.tenantId, parsed.data.capture, true)
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code
    // The database's own refusals, in the owner's words.
    if (code === '42501')
      return { error: 'Only the workspace owner can hide a brand.' }
    if (code === '23514')
      return {
        error: 'That brand is no longer suggested. Open Competitors again.'
      }
    return { error: 'That brand could not be hidden. Try again.' }
  }
  revalidatePath('/inspiration')
  // Said in the card's answer place, which stays when the row leaves.
  const brand = parsed.data.name || 'this brand'
  return {
    message: `Hidden. ${defaultBrandPresentation.assistantName} won’t suggest ${brand} again.`
  }
}

const reportForm = z.object({
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(253)
    .regex(/^[a-z0-9.-]+$/),
  name: z.unknown().optional().transform(answerName)
})

/**
 * Write report now (INS-BRK-001, owner's ask of 8 Dec): writes the report
 * on one followed brand straight away instead of waiting for the hourly
 * run. Owner only, as it can use the platform's AI. The brand must be one
 * this workspace follows, read with the owner's own rights; only then is
 * the shared report written with the service role.
 */
export async function writeReportNow(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner')
    return { error: 'Only the workspace owner can write a report.' }
  const parsed = reportForm.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: 'Reload the page and try again.' }
  const db = await createClient()
  const service = createServiceClient()
  if (!db || !service || process.env.AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' }
  const followed = await db
    .from('competitor_subscriptions')
    .select('capture_id,competitor_captures!inner(domain)')
    .eq('tenant_id', context.tenantId)
    .eq('active', true)
    .eq('competitor_captures.domain', parsed.data.domain)
    .limit(1)
  if (followed.error)
    return { error: 'The report could not be written. Try again in a minute.' }
  const capture = followed.data?.[0]?.capture_id
  if (!capture)
    return { error: 'You no longer follow this brand. Open Competitors again.' }
  const brand = parsed.data.name || parsed.data.domain
  const result = await writeBreakdownNow(service, capture)
  revalidatePath('/inspiration')
  if (result.state === 'written')
    return {
      message:
        result.source === 'ai'
          ? `Report on ${brand} written.`
          : `Report on ${brand} written from the numbers. ${defaultBrandPresentation.assistantName} words it once its AI is switched on.`
    }
  if (result.state === 'fresh')
    return {
      message: `The report on ${brand} was written in the last ${onDemandEveryMinutes} minutes. It is up to date.`
    }
  if (result.state === 'no_emails')
    return {
      error: `No emails from ${brand} are ready yet. Each email is read a few minutes after it arrives. Try again soon.`
    }
  return { error: 'The report could not be written. Try again in a minute.' }
}
