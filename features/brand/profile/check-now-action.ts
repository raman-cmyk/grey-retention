'use server'

import { revalidatePath } from 'next/cache'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { checkBrandNow, type CheckNowAnswer } from './check-now'

/** The Brand page's Check now button (owner only, checked again here). */
export async function checkBrandNowAction(): Promise<CheckNowAnswer> {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner')
    return { error: 'Only the workspace owner can check the brand again.' }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Sign in through Supabase to check the brand again.' }
  const answer = await checkBrandNow(db, context.tenantId)
  if (!answer.error) revalidatePath('/brand')
  return answer
}
