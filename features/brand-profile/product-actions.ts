'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionResult } from '@/components/gros/action'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { untyped } from '@/features/popups/data'
import { createClient } from '@/lib/supabase/server'
import { productChoices, productChoiceSaved } from './product-choice'

const input = z.object({
  product: z.string().uuid(),
  choice: z.enum(productChoices)
})

/**
 * The owner hides one of his products from every email, pushes it first, or
 * puts it back (UI-BRAND-9). The database checks the owner again and keeps
 * his choice through every later catalog read.
 */
export async function setProductChoice(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner')
    return { error: 'Only the workspace owner can change this.' }
  const parsed = input.safeParse({
    product: form.get('product'),
    choice: form.get('choice')
  })
  if (!parsed.success) return { error: 'Reload the page and try again.' }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Please sign in again. Nothing was changed.' }
  const { error } = await untyped(db).rpc('set_product_choice', {
    t: context.tenantId,
    product: parsed.data.product,
    choice: parsed.data.choice
  })
  if (error) {
    if (error.code === '42501')
      return { error: 'Only the workspace owner can change this.' }
    if (error.code === 'P0002')
      return {
        error: 'This product is no longer in your store. Reload the page.'
      }
    if (error.message?.startsWith('This product cannot be shown'))
      return {
        error:
          'Emails cannot show this product yet (it has no photo), so it cannot go first.'
      }
    return { error: 'That could not be saved. Try again.' }
  }
  for (const path of ['/brand', '/brand/products', '/home'])
    revalidatePath(path)
  return { message: productChoiceSaved[parsed.data.choice] }
}
