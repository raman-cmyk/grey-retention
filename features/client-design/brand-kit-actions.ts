'use server'

import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionResult } from '@/components/gros/action'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { untyped } from '@/features/popups/data'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { designDb } from './store'
import { brandDesignIcons } from './brand-kit'
import { socialPlatforms, socialProfileUrl } from './social-platforms'
import { rasterizeArtwork } from './uploads'

export async function saveBrandSocial(
  _previous: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const { tenantId, tenantRole } = await requireRequestContext('client')
  if (tenantRole !== 'owner')
    return { error: 'Only the workspace owner can edit social profiles.' }
  const db = await createClient()
  if (!db) return { error: 'The brand kit is unavailable.' }
  const remove = form.get('remove')
  if (remove !== null) {
    const id = z.uuid().safeParse(remove)
    if (!id.success) return { error: 'Choose a social profile to remove.' }
    const result = await designDb(db)
      .from('brand_design_socials')
      .delete()
      .eq('tenant_id', tenantId)
      .eq('id', id.data)
    if (result.error)
      return { error: 'The social profile could not be removed.' }
    revalidatePath('/brand')
    return { message: 'Social profile removed.' }
  }
  const platform = z.enum(socialPlatforms).safeParse(form.get('platform'))
  const input = z.string().trim().max(1500).safeParse(form.get('url'))
  const url =
    platform.success && input.success
      ? socialProfileUrl(platform.data, input.data)
      : null
  if (!platform.success || !url)
    return { error: 'Enter a profile URL on the selected social platform.' }
  const storage = createServiceClient()?.storage.from(brandDesignIcons)
  if (!storage) return { error: 'Icon storage is unavailable.' }

  const uploaded: string[] = []
  let writingProfile = false
  try {
    const icons: Record<'light' | 'dark', string | null> = {
      light: null,
      dark: null
    }
    for (const appearance of ['light', 'dark'] as const) {
      const file = form.get(`icon_${appearance}`)
      if (!(file instanceof File) || file.size === 0) continue
      if (file.size > 400_000) throw new Error('Keep each icon under 400 KB.')
      const data = await rasterizeArtwork(
        Buffer.from(await file.arrayBuffer()),
        file.type
      )
      const path = `${tenantId}/${randomUUID()}.png`
      const upload = await storage.upload(path, data, {
        contentType: 'image/png'
      })
      if (upload.error) throw new Error('The social icon could not be stored.')
      uploaded.push(path)
      icons[appearance] = path
    }
    writingProfile = true
    const result = await untyped(db).rpc('save_brand_design_social', {
      t: tenantId,
      p_platform: platform.data,
      p_url: url,
      p_light: icons.light,
      p_dark: icons.dark
    })
    if (result.error) throw new Error('The social profile could not be saved.')
  } catch (error) {
    if (!writingProfile && uploaded.length) await storage.remove(uploaded)
    return {
      error:
        error instanceof Error
          ? error.message
          : 'The social profile could not be saved.'
    }
  }
  revalidatePath('/brand')
  return { message: 'Social profile saved.' }
}
