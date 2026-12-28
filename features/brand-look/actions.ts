'use server'

import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionResult } from '@/components/gros/action'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { connectorOrigin } from '@/features/client-design/config'
import { rasterizeArtwork } from '@/features/client-design/uploads'
import { untyped } from '@/features/popups/data'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { hexColor, maxColors } from './colors'
import { brandLogoBucket, brandLogoUrl } from './logo-url'

/**
 * The owner edits his brand's look on Brand (UI-BRAND-6): his logo, his
 * colors, and which of his website's fonts is used where. The database
 * checks the owner again and keeps his choice through every later read of
 * his website.
 */
const maxLogoBytes = 4_000_000

async function ownerDb() {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner')
    return { error: 'Only the workspace owner can change the look.' } as const
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Please sign in again. Nothing was changed.' } as const
  return { db, tenantId: context.tenantId } as const
}

function refresh() {
  for (const path of [
    '/brand',
    '/brand/assets',
    '/brand/needs',
    '/home',
    '/popups',
    '/setup'
  ])
    revalidatePath(path)
}

function refusal(error: { code?: string; message?: string }, thing: string) {
  if (error.code === '42501')
    return { error: 'Only the workspace owner can change the look.' }
  if (error.code === 'PT409')
    return {
      error: `Your ${thing} changed in another window. Reload the page, then edit again.`
    }
  if (error.message?.startsWith('Add your website'))
    return { error: 'Add your website under Voice first, then your logo.' }
  if (error.message?.startsWith('Cancel or reconcile delivery'))
    return {
      error:
        'An email is on its way to Klaviyo right now. Try again once it is there.'
    }
  return { error: `Your ${thing} could not be saved. Try again.` }
}

const appearance = z.enum(['light', 'dark'])

/** The owner's own logo for one background, or back to the website's. */
export async function saveBrandLogo(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const owner = await ownerDb()
  if ('error' in owner) return { error: owner.error }
  const { db, tenantId } = owner
  const background = appearance.safeParse(form.get('appearance'))
  if (!background.success) return { error: 'Reload the page and try again.' }
  if (form.get('reset') === '1') {
    const { error } = await untyped(db).rpc('set_brand_logo', {
      t: tenantId,
      appearance: background.data,
      url: null
    })
    if (error) return refusal(error, 'logo')
    refresh()
    return { message: 'Back to the logo on your website.' }
  }
  const file = form.get('logo')
  if (!(file instanceof File) || !file.size)
    return { error: 'Choose a picture of your logo.' }
  if (file.size > maxLogoBytes) return { error: 'Choose a picture under 4 MB.' }
  const storage = createServiceClient()?.storage.from(brandLogoBucket)
  // Emails load the logo from the app's own https address.
  const origin = connectorOrigin()
  if (!storage || !origin)
    return { error: 'Logos cannot be uploaded here right now.' }
  let picture: Buffer
  try {
    picture = await rasterizeArtwork(
      Buffer.from(await file.arrayBuffer()),
      file.type
    )
  } catch {
    return {
      error: 'This picture could not be read. Use a PNG, JPG, WebP or SVG.'
    }
  }
  const id = randomUUID()
  const path = `${id}.png`
  const upload = await storage.upload(path, picture, {
    contentType: 'image/png'
  })
  if (upload.error) return { error: 'Your logo could not be saved. Try again.' }
  const { error } = await untyped(db).rpc('set_brand_logo', {
    t: tenantId,
    appearance: background.data,
    url: brandLogoUrl(origin, id)
  })
  if (error) {
    // A refused change leaves nothing behind; an unclear one keeps the file.
    if (error.code) await storage.remove([path])
    return refusal(error, 'logo')
  }
  refresh()
  return { message: 'Logo saved. New emails and popups use it.' }
}

/** The owner's colors, main color first. */
export async function saveBrandColors(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const owner = await ownerDb()
  if ('error' in owner) return { error: owner.error }
  const revision = z
    .string()
    .regex(/^\d{1,9}$/)
    .safeParse(form.get('revision'))
  if (!revision.success) return { error: 'Reload the page and try again.' }
  const typed = form.getAll('color').map(String)
  const colors = typed.map(hexColor)
  const wrong = colors.findIndex((c) => !c)
  if (wrong >= 0)
    return {
      error: `“${typed[wrong]!.slice(0, 20)}” is not a color. Write it like #1D3B2F.`
    }
  if (colors.length > maxColors)
    return { error: `Keep at most ${maxColors} colors.` }
  const { error } = await untyped(owner.db).rpc('save_brand_colors', {
    t: owner.tenantId,
    expected_revision: Number(revision.data),
    colors
  })
  if (error) return refusal(error, 'colors')
  refresh()
  return { message: 'Colors saved. New emails and popups use them.' }
}

const family = z.string().max(60)

/** Which of the website's fonts is for headings and which for text. */
export async function saveBrandFonts(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const owner = await ownerDb()
  if ('error' in owner) return { error: owner.error }
  const heading = family.safeParse(form.get('heading'))
  const body = family.safeParse(form.get('body'))
  if (!heading.success || !body.success)
    return { error: 'Reload the page and try again.' }
  const { error } = await untyped(owner.db).rpc('choose_brand_fonts', {
    t: owner.tenantId,
    heading: heading.data || null,
    body: body.data || null
  })
  if (error)
    return error.message?.startsWith('Choose a font')
      ? {
          error:
            'That font is not on your website any more. Reload the page and choose again.'
        }
      : refusal(error, 'fonts')
  refresh()
  return { message: 'Fonts saved. New emails and popups use them.' }
}
