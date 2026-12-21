'use server'
import { z } from 'zod'
import { revalidatePath } from 'next/cache'
import type { ActionResult } from '@/components/gros/action'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { libraryCommand } from '@/features/email/block-library/crawl-data'
export async function moveBlockCategory(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const auth = await requireRequestContext('admin')
  if (auth.adminRole !== 'super_admin')
    return { error: 'Super admin required.' }
  const value = z
    .object({
      block: z.uuid(),
      name: z
        .string()
        .trim()
        .min(1)
        .max(100)
        .refine((s) => !/[\x00-\x1f\x7f]/.test(s)),
      shown: z.iso.datetime({ offset: true })
    })
    .safeParse({
      block: form.get('block'),
      name: form.get('category'),
      shown: form.get('shown')
    })
  if (!value.success) return { error: 'Enter a category, then try again.' }
  const db = await createClient()
  if (!db) return { error: 'Library unavailable.' }
  try {
    await libraryCommand(db, 'admin_move_library_block', {
      block: value.data.block,
      category_name: value.data.name,
      shown: value.data.shown
    })
  } catch (e) {
    return {
      error:
        (e as { code?: string }).code === 'PT409'
          ? 'This block changed. Reload the page.'
          : 'Could not save the category. Try again.'
    }
  }
  revalidatePath('/admin/templates')
  return { message: 'Category saved.' }
}
