'use server'

import { randomUUID } from 'node:crypto'
import type { Route } from 'next'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import type { ActionResult } from '@/components/gros/action'
import { requireRequestContext } from '@/features/auth/application/request-context'
import {
  checkCard,
  isOwnKey,
  maxTemplatePictures,
  movedOrder,
  originalCards,
  templateKeySchema,
  templatePictureBucket
} from '@/features/journey/template-library'
import { readTemplateLibrary } from '@/features/journey/template-library-read'
import { untyped } from '@/features/popups/data'
import { createClient } from '@/lib/supabase/server'
import { storePicture } from './store-picture'
import { refusal } from './words'

/**
 * FLOW-TEMPLATES-001: super admins edit the flow templates every store sees
 * in Add new flow. The database checks the super admin again and logs each
 * change. A flow that was built already keeps what it was built with.
 */
const adminHref = '/admin/flow-templates'
const reload = { error: 'Reload the page and try again.' }
const notSuper = {
  error: 'Only a signed-in super admin can change the flow templates.'
}

async function superDb() {
  const context = await requireRequestContext('admin')
  if (context.adminRole !== 'super_admin' || process.env.AUTH_MODE === 'demo')
    return null
  return createClient()
}

const targetSchema = z.object({
  key: templateKeySchema,
  expected: z.coerce.number().int().min(0)
})
const opened = (form: FormData) =>
  targetSchema.safeParse({
    key: form.get('key'),
    expected: form.get('expected') ?? undefined
  })

function done() {
  revalidatePath(adminHref, 'layout')
  revalidatePath('/admin/log')
  revalidatePath('/journey')
}

const draftSchema = z.looseObject({
  messages: z.array(
    z.looseObject({ channel: z.string(), example: z.unknown() })
  )
})
function readDraft(form: FormData) {
  try {
    return draftSchema.safeParse(JSON.parse(String(form.get('card'))))
  } catch {
    return null
  }
}

/** Saves one template: GROS's own, one of the admin's, or a new one. */
export async function saveFlowTemplate(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const target = opened(form)
  const draft = readDraft(form)
  if (!target.success || !draft?.success) return reload
  const { key, expected } = target.data
  // The new pictures, each under a name the check can take until it is kept.
  const files = draft.data.messages.flatMap((message, i) => {
    const file = form.get(`design.${i}`)
    if (!(file instanceof File) || !file.size || message.channel !== 'email')
      return []
    const name: string = randomUUID()
    message.example = { ...Object(message.example), design: name }
    return [{ name, file }]
  })
  if (files.reduce((sum, { file }) => sum + file.size, 0) > maxTemplatePictures)
    return { error: 'Choose pictures under 4 MB in total.' }
  const checked = checkCard(draft.data)
  if ('error' in checked) return checked
  const { card } = checked
  const original = originalCards.get(key)
  if (original && original.kind !== card.kind) return reload
  const db = await superDb()
  if (!db) return notSuper
  const stored: (() => PromiseLike<unknown>)[] = []
  const undo = () => Promise.all(stored.map((remove) => remove()))
  for (const { name, file } of files) {
    const picture = await storePicture(file, templatePictureBucket, {
      width: 750,
      height: 6000
    })
    if ('error' in picture) {
      await undo()
      return { error: picture.error }
    }
    stored.push(picture.remove)
    for (const m of card.messages)
      if (m.channel === 'email' && m.example.design === name)
        m.example.design = picture.id
  }
  const { error } = await untyped(db).rpc('admin_save_flow_template', {
    template: key,
    card,
    expected
  })
  if (error) {
    // A refused change leaves nothing behind; an unclear one keeps the file.
    if (error.code) await undo()
    return { error: refusal(error) }
  }
  done()
  if (expected === 0 && isOwnKey(key)) redirect(`${adminHref}/${key}` as Route)
  return {
    message: card.hidden
      ? `Saved. Stores do not see ${card.name}.`
      : `Saved. Every store now sees this ${card.name} template.`
  }
}

/** Puts one of GROS's own back to its original, or deletes an admin's own. */
export async function resetFlowTemplate(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const target = opened(form)
  if (!target.success) return reload
  const db = await superDb()
  if (!db) return notSuper
  const { key, expected } = target.data
  const { error } = await untyped(db).rpc('admin_reset_flow_template', {
    template: key,
    expected
  })
  if (error) return { error: refusal(error) }
  done()
  if (isOwnKey(key)) redirect(adminHref as Route)
  return { message: 'The template is back to its original.' }
}

/** Moves one template past its neighbour in the same menu. */
export async function moveFlowTemplate(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const target = z
    .object({ key: templateKeySchema, way: z.enum(['earlier', 'later']) })
    .safeParse({ key: form.get('key'), way: form.get('way') })
  if (!target.success) return reload
  const db = await superDb()
  if (!db) return notSuper
  const library = await readTemplateLibrary(db).catch(() => null)
  if (!library) return { error: 'The templates could not be read. Try again.' }
  const templates = movedOrder(library, target.data.key, target.data.way)
  if (!templates) return {}
  const { error } = await untyped(db).rpc('admin_order_flow_templates', {
    templates
  })
  if (error) return { error: refusal(error) }
  done()
  return {}
}
