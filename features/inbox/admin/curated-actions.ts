'use server'
import { z } from 'zod'
import { revalidatePath } from 'next/cache'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import type { FormResult } from '@/components/ui/action-form'
import { industries } from '@/features/intelligence/taxonomy'
import { observerEnabled, observerSelection } from '../observer-sheet'
import { sha256 } from '../addresses'

/** Approval is re-read when saving. A brand needs no email or manual setup. */
export async function saveCuratedNiche(
  _: FormResult,
  form: FormData
): Promise<FormResult> {
  await requireRequestContext('admin')
  const input = z
    .object({ brand: z.string().min(1).max(253), niche: z.enum(industries) })
    .safeParse(Object.fromEntries(form))
  if (!input.success) return { error: 'Choose a niche and try again.' }
  if (!observerEnabled() || process.env.AUTH_MODE === 'demo')
    return { error: 'The Observer Sheet is not connected.' }
  const db = await createClient()
  if (!db) return { error: 'Sign in as an admin to save a niche.' }
  try {
    const catalog = await observerSelection().readCatalog()
    const brand = catalog.brands.find((b) => b.id === input.data.brand)
    if (!brand?.domain)
      return {
        error:
          'This brand needs an Exemplary approval and website in the Sheet. Refresh the page.'
      }
    const current = await db
      .from('competitor_captures')
      .select('alias_slug,brand_name,synthetic')
      .eq('domain', brand.domain)
      .maybeSingle()
    if (current.error || current.data?.synthetic)
      return { error: 'The brand could not be read. Try again.' }
    const saved = await db.rpc('admin_save_inbox_brand', {
      brand_domain: brand.domain,
      alias:
        current.data?.alias_slug ??
        'observer-' + sha256(brand.domain).slice(0, 24),
      name: (current.data?.brand_name?.trim() || brand.domain).slice(0, 120),
      brand_niche: input.data.niche
    })
    if (saved.error)
      return { error: 'The niche could not be saved. Try again.' }
    revalidatePath('/admin/inbox')
    revalidatePath('/inspiration')
    return { message: 'Niche saved.' }
  } catch {
    return { error: 'The Sheet could not be checked. Try again in a moment.' }
  }
}
