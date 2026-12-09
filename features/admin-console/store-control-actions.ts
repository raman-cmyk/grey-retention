'use server'

import { z } from 'zod'
import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import type { Route } from 'next'
import type { ActionResult } from '@/components/gros/action'
import {
  activeTenantCookieName,
  requireRequestContext
} from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import type { StoreControlRpc } from './store-controls-data'
import { refusal } from './words'

const id = z.uuid()
const text = (form: FormData, key: string) =>
  typeof form.get(key) === 'string' ? String(form.get(key)) : ''
const money = z
  .string()
  .trim()
  .regex(/^\d+(?:\.\d{1,2})?$/, 'Use dollars with up to two decimal places.')
  .transform((v) => Math.round(Number(v) * 1_000_000))
  .pipe(z.number().int().min(10000).max(1_000_000_000))
const emailLimit = z.union([
  z.literal('').transform(() => null),
  z.coerce.number().int().min(1).max(1000)
])

async function adminDb(superOnly = false) {
  const context = await requireRequestContext('admin')
  if (superOnly && context.adminRole !== 'super_admin') return null
  if (process.env.AUTH_MODE === 'demo') return null
  return createClient()
}
function changed(store: string) {
  for (const path of [
    `/admin/clients/${store}`,
    '/admin/plans',
    '/admin/ai',
    '/admin/log',
    '/settings'
  ])
    revalidatePath(path)
}
export async function saveStoreLimits(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const db = await adminDb(true)
  if (!db) return { error: 'Only a signed-in super admin can change limits.' }
  const v = z
    .object({
      store: id,
      cycle: id,
      allocation: money,
      daily: money,
      emails: emailLimit,
      shownAllocation: z.coerce.number().int().nonnegative(),
      shownDaily: z.coerce.number().int().nonnegative(),
      shownEmails: emailLimit,
      reason: z.string().trim().min(3).max(300)
    })
    .refine((v) => v.daily <= v.allocation, {
      message: 'The daily cap cannot exceed the cycle allowance.'
    })
    .safeParse({
      store: form.get('store'),
      cycle: form.get('cycle'),
      allocation: text(form, 'allocation'),
      daily: text(form, 'daily'),
      emails: text(form, 'emails'),
      shownAllocation: text(form, 'shownAllocation'),
      shownDaily: text(form, 'shownDaily'),
      shownEmails: text(form, 'shownEmails'),
      reason: text(form, 'reason')
    })
  if (!v.success)
    return { error: v.error.issues[0]?.message ?? 'Check the limits.' }
  const x = v.data
  const rpc = db.rpc.bind(db) as unknown as StoreControlRpc
  const result = await rpc('admin_set_store_limits', {
    store: x.store,
    cycle: x.cycle,
    allocation: x.allocation,
    daily: x.daily,
    email_limit: x.emails,
    shown_allocation: x.shownAllocation,
    shown_daily: x.shownDaily,
    shown_email_limit: x.shownEmails,
    reason: x.reason
  })
  if (result.error)
    return {
      error: ['PT409', '23514'].includes(result.error.code ?? '')
        ? (result.error.message ?? 'Reload before changing limits.')
        : refusal(result.error)
    }
  changed(x.store)
  return {
    message:
      'Cycle limits saved. Existing usage and the renewal date are unchanged.'
  }
}
export async function addStoreNote(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const db = await adminDb()
  if (!db) return { error: 'Please sign in again.' }
  const v = z
    .object({ store: id, note: z.string().trim().min(3).max(2000) })
    .safeParse({ store: form.get('store'), note: text(form, 'note') })
  if (!v.success) return { error: 'Write a note of 3 to 2,000 characters.' }
  const result = await (db.rpc.bind(db) as unknown as StoreControlRpc)(
    'admin_add_store_note',
    v.data
  )
  if (result.error) return { error: refusal(result.error) }
  changed(v.data.store)
  return { message: 'Internal note added.' }
}

const destinations = {
  home: '/home',
  brand: '/brand',
  images: '/brand/assets',
  offers: '/settings?section=campaigns',
  campaigns: '/plan',
  results: '/results',
  popups: '/popups',
  connections: '/settings?section=connections'
} as const

/** Selects an existing membership; never grants access or impersonates an owner. */
export async function openStoreTool(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const db = await adminDb()
  if (!db) return { error: 'Please sign in again.' }
  const v = z
    .object({
      store: id,
      tool: z.enum([
        'home',
        'brand',
        'images',
        'offers',
        'campaigns',
        'results',
        'popups',
        'connections'
      ])
    })
    .safeParse({ store: form.get('store'), tool: form.get('tool') })
  if (!v.success) return { error: 'Choose a store tool.' }
  const result = await db.rpc('resolve_client_context', {
    requested_tenant_id: v.data.store
  })
  if (
    result.error ||
    !result.data?.some((row) => row.tenant_id === v.data.store)
  )
    return {
      error:
        'You are not a member of this store. Open a support visit to view it as Staff.'
    }
  ;(await cookies()).set(activeTenantCookieName, v.data.store, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/'
  })
  redirect(destinations[v.data.tool] as Route)
}
