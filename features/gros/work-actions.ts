'use server'
import { after } from 'next/server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import type { Json } from '@/lib/supabase/database.types'
import { checkedWork } from './work-contract'
import { workRecordSchema, workRpc } from './work-store'
import { draftCreationEnabled, runGrosWork } from './work-worker'

const target = z.object({ id: z.uuid(), revision: z.number().int().positive() })
export async function saveGrosWork(input: unknown) {
  const ctx = await requireRequestContext('client')
  if (ctx.tenantRole !== 'owner')
    return { error: 'Only the workspace owner edits saved work.' } as const
  const db = await createClient()
  if (!db) return { error: 'Sign in again to save your work.' } as const
  try {
    const x = target.extend({ proposal: z.unknown() }).parse(input)
    const proposal = checkedWork(x.proposal)
    const r = await workRpc(db)('edit_gros_work', {
      t: ctx.tenantId,
      work: x.id,
      expected: x.revision,
      proposal: proposal as unknown as Json
    })
    if (r.error)
      return {
        error:
          r.error.code === 'PT409'
            ? 'This work changed or has already been submitted. Reload it before editing.'
            : 'Your changes could not be saved.'
      } as const
    const read = await workRpc(db)('gros_work_status', {
      t: ctx.tenantId,
      work: x.id
    })
    if (read.error)
      return {
        error:
          'Saved, but the latest version could not be read. Reload this page.'
      } as const
    revalidatePath('/gros/work')
    revalidatePath(`/gros/work/${x.id}`)
    return { work: workRecordSchema.parse(read.data) } as const
  } catch (error) {
    return {
      error:
        error instanceof z.ZodError
          ? 'Check the proposal fields.'
          : error instanceof Error
            ? error.message
            : 'Your work could not be saved.'
    } as const
  }
}
export async function confirmGrosWork(input: unknown) {
  const ctx = await requireRequestContext('client')
  if (ctx.tenantRole !== 'owner')
    return {
      error: 'Only the workspace owner creates drafts in Klaviyo.'
    } as const
  const x = target.extend({ confirmed: z.literal(true) }).safeParse(input)
  if (!x.success)
    return {
      error: 'Review the saved version before creating drafts.'
    } as const
  if (!draftCreationEnabled())
    return {
      error:
        'Draft export is disabled by the server write lock. Your proposal is saved.'
    } as const
  const db = await createClient()
  if (!db) return { error: 'Sign in again to create drafts.' } as const
  const current = await workRpc(db)('gros_work_status', {
    t: ctx.tenantId,
    work: x.data.id
  })
  const parsed = workRecordSchema.safeParse(current.data)
  if (current.error || !parsed.success)
    return { error: 'This saved work is unavailable.' } as const
  try {
    checkedWork(parsed.data.proposal)
  } catch {
    return {
      error: 'Revise the creation steps before exporting this work.'
    } as const
  }
  const r = await workRpc(db)('confirm_gros_work', {
    t: ctx.tenantId,
    work: x.data.id,
    expected: x.data.revision
  })
  if (r.error)
    return {
      error:
        r.error.code === 'PT409'
          ? 'This version changed. Reload and review it.'
          : 'Draft creation could not be queued.'
    } as const
  after(async () => {
    const service = createServiceClient()
    if (service) await runGrosWork(service, x.data.id)
  })
  revalidatePath(`/gros/work/${x.data.id}`)
  return { queued: true } as const
}
export async function grosWorkVersion(input: unknown) {
  const ctx = await requireRequestContext('client'),
    db = await createClient()
  const x = target.safeParse(input)
  if (!db || !x.success)
    return { error: 'This version is unavailable.' } as const
  const r = await workRpc(db)('gros_work_version', {
    t: ctx.tenantId,
    work: x.data.id,
    version: x.data.revision
  })
  try {
    if (r.error) throw r.error
    return { proposal: checkedWork(r.data) } as const
  } catch {
    return { error: 'This version is unavailable.' } as const
  }
}
