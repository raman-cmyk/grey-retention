'use server'

import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { readBrandPopup } from './data'
import { checkPopupConflicts } from './conflicts-server'
import type { PopupConflictReport } from './conflicts'

export async function checkOtherPopups(
  id: string
): Promise<{ report: PopupConflictReport } | { error: string }> {
  const context = await requireRequestContext('client')
  if (process.env.AUTH_MODE === 'demo')
    return { error: 'Sign in to check your store’s other popups.' }
  if (!z.uuid().safeParse(id).success)
    return { error: 'Reload the popup and try again.' }
  if (!['owner', 'admin'].includes(context.tenantRole))
    return { error: 'Ask your workspace owner to check other popups.' }
  const db = await createClient()
  if (!db) return { error: 'Please sign in again.' }
  const popup = await readBrandPopup(db, context.tenantId, id)
  if (!popup) return { error: 'This popup could not be read.' }
  const profile = await db
    .from('brand_profiles')
    .select('domain')
    .eq('tenant_id', context.tenantId)
    .maybeSingle()
  if (profile.error)
    return { error: 'Your website address could not be read. Try again.' }
  return {
    report: await checkPopupConflicts(
      db,
      context.tenantId,
      profile.data?.domain ?? '',
      popup.popup.klaviyo.formId
    )
  }
}
