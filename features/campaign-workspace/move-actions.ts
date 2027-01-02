'use server'

import { after } from 'next/server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { autopilotLooksAgain } from '@/features/autopilot/store'
import { storeToday } from '@/features/strategy/load'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { campaignPageData } from './data'
import { moveCampaign, moveProblem, type MoveAnswer } from './move-service'
import { moveActive, moveTable } from './move-store'
import { continueCampaignMove } from './move-worker'

async function session() {
  const context = await resolveRequestContext('client')
  if (!context || context.kind !== 'client' || context.tenantRole !== 'owner')
    throw new Error('Only the workspace owner can move campaigns.')
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    throw new Error('Sign in to your configured workspace.')
  return { context, db }
}

export async function moveCampaignAction(
  input: unknown
): Promise<MoveAnswer | { error: string }> {
  try {
    const { context, db } = await session()
    const service = createServiceClient()
    const result = await moveCampaign(input, context, db, service, {
      today: storeToday(context.timezone),
      card: async (month, id) =>
        (await campaignPageData(context, month)).cards.find((c) => c.id === id)
    })
    if (result.state === 'moving' && service)
      after(() => continueCampaignMove(service, result.move))
    if (result.state !== 'confirm') {
      await autopilotLooksAgain(db, context.tenantId)
      revalidatePath('/plan')
    }
    return result
  } catch (error) {
    return { error: moveProblem(error) }
  }
}

/** How a move in Klaviyo is going. */
export async function campaignMoveStatus(
  input: unknown
): Promise<{ state: 'moving' | 'moved' } | { error: string } | null> {
  try {
    const id = z.string().min(1).max(120).parse(input)
    const { context, db } = await session()
    const row = await moveTable(db)
      .select('id,state,error,available_at')
      .eq('tenant_id', context.tenantId)
      .eq('actor_id', context.userId)
      .eq('card_id', id)
      .maybeSingle()
    if (row.error) return null
    if (!row.data || row.data.state === 'placed') return { state: 'moved' }
    if (moveActive(row.data.state)) {
      const { id: move, available_at } = row.data
      const service = createServiceClient()
      // One step at a time: the lease keeps two of these apart.
      if (service && Date.parse(available_at) <= Date.now())
        after(() => continueCampaignMove(service, move))
      return { state: 'moving' }
    }
    revalidatePath('/plan')
    return row.data.state === 'moved'
      ? { state: 'moved' }
      : {
          error:
            row.data.error ?? 'The campaign was not moved. Check it in Klaviyo.'
        }
  } catch {
    // Not knowing for a moment is not a failure.
    return null
  }
}
