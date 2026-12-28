'use server'

import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import sharp from 'sharp'
import { z } from 'zod'
import type { ActionResult } from '@/components/gros/action'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { playbookIds } from '@/features/campaign-workspace/playbooks'
import {
  cardPictureBucket,
  firstCardCount,
  maxCardPictures,
  sequenceCardSchema
} from '@/features/campaign-workspace/sequence-cards'
import { sniffImage } from '@/features/inbox/images'
import { untyped } from '@/features/popups/data'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { refusal } from './words'

/**
 * SEQ-CARDS: super admins edit the campaign sequence cards every store sees.
 * The database checks the super admin again and logs each change.
 */
const text = (form: FormData, key: string) => {
  const v = form.get(key)
  return typeof v === 'string' ? v.replaceAll('\r\n', '\n') : ''
}

async function superDb() {
  const context = await requireRequestContext('admin')
  if (context.adminRole !== 'super_admin' || process.env.AUTH_MODE === 'demo')
    return null
  return createClient()
}
const notSuper = { error: 'Only a signed-in super admin can change the cards.' }

const known = z.object({
  playbook: z.enum(playbookIds as [string, ...string[]]),
  expected: z.coerce.number().int().min(0)
})
const opened = (form: FormData) =>
  known.safeParse({
    playbook: text(form, 'playbook'),
    expected: text(form, 'expected')
  })

function done() {
  revalidatePath('/admin/sequences', 'layout')
  revalidatePath('/admin/log')
  revalidatePath('/plan')
}

/** A new picture for one email: stored, or why it was not. */
async function storePicture(file: File) {
  const storage = createServiceClient()?.storage.from(cardPictureBucket)
  if (!storage) return { error: 'Pictures cannot be uploaded here right now.' }
  const bytes = Buffer.from(await file.arrayBuffer())
  let picture: Buffer
  try {
    const type = sniffImage(bytes)?.contentType
    if (!type || type === 'image/gif') throw new Error('Not a photo')
    picture = await sharp(bytes, { limitInputPixels: 32_000_000 })
      .rotate()
      .resize({
        width: 800,
        height: 1200,
        fit: 'inside',
        withoutEnlargement: true
      })
      .webp({ quality: 82 })
      .toBuffer()
  } catch {
    return { error: 'This picture could not be read. Use a PNG, JPG or WebP.' }
  }
  const id = randomUUID()
  const { error } = await storage.upload(`${id}.webp`, picture, {
    contentType: 'image/webp'
  })
  return error
    ? { error: 'The picture could not be saved. Try again.' }
    : { id, remove: () => storage.remove([`${id}.webp`]) }
}

/** Saves what one card shows. */
export async function saveSequenceCard(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const target = opened(form)
  if (!target.success) return { error: 'Reload the page and try again.' }
  const mail = (side: 'front' | 'back') => ({
    layout: text(form, `${side}.layout`),
    headline: text(form, `${side}.headline`),
    body: text(form, `${side}.body`),
    button: text(form, `${side}.button`),
    picture: text(form, `${side}.picture`) || null
  })
  const parsed = sequenceCardSchema.safeParse({
    name: text(form, 'name'),
    theme: text(form, 'theme'),
    front: mail('front'),
    back: mail('back'),
    text: text(form, 'text'),
    hidden: form.get('hidden') === 'on'
  })
  if (!parsed.success)
    return { error: parsed.error.issues[0]?.message ?? 'Check the card.' }
  const db = await superDb()
  if (!db) return notSuper
  const card = parsed.data
  const files = (['front', 'back'] as const).flatMap((side) => {
    const file = form.get(`${side}.file`)
    return file instanceof File && file.size ? [{ side, file }] : []
  })
  if (files.reduce((sum, { file }) => sum + file.size, 0) > maxCardPictures)
    return { error: 'Choose pictures under 4 MB in total.' }
  const stored: (() => PromiseLike<unknown>)[] = []
  const undo = () => Promise.all(stored.map((remove) => remove()))
  for (const { side, file } of files) {
    const picture = await storePicture(file)
    if ('error' in picture) {
      await undo()
      return { error: picture.error }
    }
    stored.push(picture.remove)
    card[side].picture = picture.id
  }
  const { error } = await untyped(db).rpc('admin_save_sequence_card', {
    playbook: target.data.playbook,
    card,
    expected: target.data.expected
  })
  if (error) {
    // A refused change leaves nothing behind; an unclear one keeps the file.
    if (error.code) await undo()
    return { error: refusal(error) }
  }
  done()
  return {
    message: card.hidden
      ? `Saved. Stores no longer see ${card.name}.`
      : `Saved. Every store now sees this ${card.name} card.`
  }
}

/** Puts one card back to how it was first made. */
export async function resetSequenceCard(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const target = opened(form)
  if (!target.success) return { error: 'Reload the page and try again.' }
  const db = await superDb()
  if (!db) return notSuper
  const { error } = await untyped(db).rpc(
    'admin_reset_sequence_card',
    target.data
  )
  if (error) return { error: refusal(error) }
  done()
  return { message: 'The card is back to its original.' }
}

/** The four cards Campaigns shows before See all. */
export async function setFirstSequenceCards(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const chosen = z
    .array(z.enum(playbookIds as [string, ...string[]]))
    .length(firstCardCount)
    .safeParse(form.getAll('first'))
  if (!chosen.success) return { error: 'Reload the page and try again.' }
  if (new Set(chosen.data).size !== firstCardCount)
    return { error: 'Choose four different cards.' }
  const db = await superDb()
  if (!db) return notSuper
  const { error } = await untyped(db).rpc('admin_set_first_sequence_cards', {
    playbooks: chosen.data
  })
  if (error) return { error: refusal(error) }
  done()
  return { message: 'Saved. Campaigns now shows these four first.' }
}
