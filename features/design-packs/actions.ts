'use server'

import type { Route } from 'next'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import type { ActionResult } from '@/components/gros/action'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createServiceClient } from '@/lib/supabase/service'
import { adminPacks, packCommand, packRefused, type PackCommand } from './data'

/** PACK-001: the super admin's changes to a design pack. */
async function superAdmin() {
  const auth = await requireRequestContext('admin')
  if (auth.adminRole !== 'super_admin')
    return { error: 'Only a super admin can change design packs.' } as const
  const service = createServiceClient()
  return service
    ? { service, actor: auth.userId }
    : ({ error: 'Design packs are unavailable right now.' } as const)
}
const stale = 'Reload the page and try again.'

const packForm = z.object({
  pack: z.uuid().optional(),
  name: z.string().trim().min(1).max(60),
  note: z.string().trim().max(140).default('')
})

/** Make a pack, or change its name and line. A new one opens at once. */
export async function saveDesignPack(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const admin = await superAdmin()
  if ('error' in admin) return { error: admin.error }
  const parsed = packForm.safeParse(Object.fromEntries(form))
  if (!parsed.success)
    return {
      error: 'Give the pack a name of at most 60 characters, and a short line.'
    }
  const { pack, name, note } = parsed.data
  const saved = await packCommand(admin.service, 'save_design_pack', {
    actor: admin.actor,
    pack: pack ?? null,
    pack_name: name,
    pack_note: note
  })
  if (saved.error || typeof saved.data !== 'string')
    return { error: packRefused(saved.error ?? {}) }
  revalidatePath('/admin/design-packs')
  if (pack) return { message: 'Saved.' }
  redirect(`/admin/design-packs/${saved.data}` as Route)
}

const emailForm = z.object({ pack: z.uuid(), email: z.uuid() })
async function changeEmail(
  name: PackCommand,
  form: FormData,
  message: string
): Promise<ActionResult> {
  const admin = await superAdmin()
  if ('error' in admin) return { error: admin.error }
  const parsed = emailForm.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: stale }
  const done = await packCommand(admin.service, name, parsed.data)
  if (done.error) return { error: packRefused(done.error) }
  revalidatePath(`/admin/design-packs/${parsed.data.pack}`)
  return { message }
}

export async function addPackEmail(_state: ActionResult, form: FormData) {
  return changeEmail('add_design_pack_email', form, 'Added to the pack.')
}
export async function removePackEmail(_state: ActionResult, form: FormData) {
  return changeEmail(
    'remove_design_pack_email',
    form,
    'Taken out of the pack. It is still in the Email library.'
  )
}
export async function movePackEmail(_state: ActionResult, form: FormData) {
  return changeEmail('move_design_pack_email', form, 'Moved.')
}

const showForm = z.object({ pack: z.uuid(), show: z.enum(['yes', 'no']) })

/** Show a pack to every store owner, or hide it from new choices. */
export async function showDesignPack(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const admin = await superAdmin()
  if ('error' in admin) return { error: admin.error }
  const parsed = showForm.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: stale }
  const on = parsed.data.show === 'yes'
  const none = 'Add an email first, and wait until GROS has read it.'
  if (on) {
    const [pack] = await adminPacks(admin.service, parsed.data.pack).catch(
      () => []
    )
    if (!pack) return { error: stale }
    if (!pack.ready) return { error: none }
  }
  const done = await packCommand(admin.service, 'publish_design_pack', {
    pack: parsed.data.pack,
    on_show: on
  })
  if (done.error)
    return {
      error: done.error.code === '23514' ? none : packRefused(done.error)
    }
  revalidatePath('/admin/design-packs')
  revalidatePath(`/admin/design-packs/${parsed.data.pack}`)
  return {
    message: on
      ? 'Store owners see this pack now.'
      : 'Hidden. Stores that already chose it keep it.'
  }
}
