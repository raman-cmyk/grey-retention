'use server'

import type { Route } from 'next'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import type { SetupAnswer } from '@/features/onboarding/setup-actions'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { readBrandSocials } from '@/features/client-design/brand-kit'
import {
  socialPlatforms,
  socialProfileUrl
} from '@/features/client-design/social-platforms'
import { untyped } from '@/features/popups/data'
import { createClient } from '@/lib/supabase/server'
import { isFooterStyle, needsSocials } from './render'

const failed = 'We could not save your footer. Try again.'

/** Saves the owner's footer, with a profile link when he gave one. From setup
 * it goes on to the next step. */
export async function saveBrandFooter(
  _state: SetupAnswer,
  form: FormData
): Promise<SetupAnswer> {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner')
    return { error: 'Only the workspace owner can choose the footer.' }
  const db = await createClient()
  if (!db) return { error: 'Please sign in again. Nothing was changed.' }
  const style = form.get('style')
  if (!isFooterStyle(style)) return { error: 'Choose a footer.' }

  const typed = String(form.get('social') ?? '').trim()
  if (typed) {
    const link = `https://${typed.replace(/^https?:\/\//i, '')}`
    const profile = socialPlatforms.flatMap((platform) => {
      const url = socialProfileUrl(platform, link)
      return url ? { platform, url } : []
    })[0]
    if (!profile || profile.url.length > 1500)
      return {
        fields: {
          social: 'Enter a profile link, like instagram.com/yourstore.'
        }
      }
    const saved = await untyped(db).rpc('save_brand_design_social', {
      t: context.tenantId,
      p_platform: profile.platform,
      p_url: profile.url,
      p_light: null,
      p_dark: null
    })
    if (saved.error) return { error: failed }
  } else if (needsSocials(style)) {
    const socials = await readBrandSocials(db, context.tenantId).catch(
      () => null
    )
    if (!socials) return { error: failed }
    if (!socials.length)
      return {
        fields: {
          social: 'Add a profile link for this footer, or choose another one.'
        }
      }
  }
  const saved = await untyped(db).rpc('set_brand_footer', {
    t: context.tenantId,
    p_style: style
  })
  if (saved.error) return { error: failed }
  revalidatePath('/setup')
  revalidatePath('/brand/assets')
  if (form.get('from') === 'setup') redirect('/setup' as Route)
  return { message: 'Saved. New emails use this footer.' }
}
