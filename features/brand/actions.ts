'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { workspaceTimezone } from '@/features/strategy/offers'
import { localTimeCandidates } from '@/lib/local-time'
import type { FormResult } from '@/components/ui/action-form'
import { rewriteBrandBookSoon } from '@/features/onboarding/brand-book-writes'
/** The first or last moment of a day where the store is. */
function dayEdge(day: string, timezone: string, edge: 'start' | 'end') {
  if (edge === 'end') {
    const last = localTimeCandidates(`${day}T23:59`, timezone).at(-1)
    return last?.replace(':00.000Z', ':59.000Z')
  }
  // In a few places the clocks jump over midnight itself.
  return (
    localTimeCandidates(`${day}T00:00`, timezone)[0] ??
    localTimeCandidates(`${day}T01:00`, timezone)[0]
  )
}
const schema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('save'),
    revision: z.coerce.number().int().nonnegative(),
    brand_name: z.string().trim().min(2).max(120),
    domain: z.string().max(300),
    positioning: z.string().max(5000),
    voice: z.string().max(5000),
    prohibitions: z.string().max(5000)
  }),
  z.object({
    kind: z.literal('approve'),
    revision: z.coerce.number().int().positive()
  }),
  z.object({
    kind: z.literal('product'),
    title: z.string().trim().min(2).max(200),
    url: z.url().refine((u) => new URL(u).protocol === 'https:'),
    price_minor: z.coerce.number().int().nonnegative(),
    stock: z.coerce.number().int().nonnegative()
  }),
  z.object({
    kind: z.literal('offer'),
    label: z.string().trim().min(2).max(200),
    offer_kind: z.enum(['evergreen', 'discount', 'sitewide']),
    depth_percent: z.coerce.number().int().min(0).max(100),
    conditions: z.string().min(1).max(2000),
    // Whole days, where the store is.
    starts_at: z.iso.date(),
    ends_at: z.iso.date()
  })
])
export async function brandAction(
  _state: FormResult,
  form: FormData
): Promise<FormResult> {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner')
    return { error: 'Only an owner may update or approve brand inputs.' }
  const parsed = schema.safeParse(Object.fromEntries(form))
  if (!parsed.success)
    return { error: parsed.error.issues[0]?.message ?? 'Check the fields.' }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Sign in through local Supabase to persist brand inputs.' }
  const v = parsed.data
  let error: { code?: string } | null = null
  // UI-BRAND-2: approving a version that is not approved yet rewrites the
  // Brand book (the database queues it with the approval); approving it
  // again changes nothing.
  let rewrites = false
  if (v.kind === 'save')
    ({ error } = await db.rpc('save_brand', {
      t: context.tenantId,
      expected_revision: v.revision,
      brand_name: v.brand_name,
      domain: v.domain,
      positioning: v.positioning,
      voice: v.voice,
      prohibitions: v.prohibitions
    }))
  if (v.kind === 'approve') {
    const before = await db
      .from('brand_profiles')
      .select('approved_revision')
      .eq('tenant_id', context.tenantId)
      .maybeSingle()
    rewrites = before.data?.approved_revision !== v.revision
    ;({ error } = await db.rpc('approve_brand', {
      t: context.tenantId,
      expected_revision: v.revision
    }))
  }
  if (v.kind === 'product')
    ({ error } = await db.rpc('create_product', {
      t: context.tenantId,
      title: v.title,
      url: v.url,
      price_minor: v.price_minor,
      stock: v.stock
    }))
  if (v.kind === 'offer') {
    const timezone = await workspaceTimezone(db, context.tenantId).catch(
      () => null
    )
    if (!timezone) return { error: 'Your offer could not be saved. Try again.' }
    const starts = dayEdge(v.starts_at, timezone, 'start')
    const ends = dayEdge(v.ends_at, timezone, 'end')
    if (!starts || !ends || starts >= ends)
      return { error: 'The end must be the start day or later.' }
    ;({ error } = await db.rpc('create_offer', {
      t: context.tenantId,
      label: v.label,
      kind: v.offer_kind,
      depth_percent: v.depth_percent,
      conditions: v.conditions,
      starts_at: starts,
      ends_at: ends
    }))
  }
  if (error)
    return {
      error:
        error.code === 'PT409'
          ? 'Brand context changed. Refresh before approving.'
          : 'Could not save. Check permissions and field values.'
    }
  // UI-BRAND-2: approving queued the Brand book's rewrite (in the same
  // transaction); it runs right after this reply.
  if (rewrites) rewriteBrandBookSoon(context.tenantId)
  revalidatePath('/setup')
  revalidatePath('/brand')
  revalidatePath('/brand/book')
  revalidatePath('/plan')
  return {
    message:
      v.kind === 'approve'
        ? rewrites
          ? 'Brand version approved. Rewriting the Brand book.'
          : 'Brand version approved.'
        : 'Saved. Refresh retains your changes.'
  }
}
