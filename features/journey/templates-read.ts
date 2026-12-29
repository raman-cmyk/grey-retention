import 'server-only'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { createClient } from '@/lib/supabase/server'
import { builtFlows, journeyBuildOn } from './built'
import { journeyView } from './read'

/** What decides what an owner can do with a template (`templateNext`). */
export async function templateState(context: ClientRequestContext) {
  const [view, db] = await Promise.all([journeyView(context), createClient()])
  const flows = db ? await builtFlows(db, context.tenantId) : []
  const buildOn = journeyBuildOn()
  const request =
    buildOn && context.tenantRole === 'owner' ? crypto.randomUUID() : null
  return { view, flows, buildOn, request }
}
