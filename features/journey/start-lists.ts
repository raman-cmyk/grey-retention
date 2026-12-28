import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { listBrandPopups } from '@/features/popups/data'
import { liveKlaviyoClient, readKlaviyoLists } from '@/features/popups/lists'
import type { Database } from '@/lib/supabase/database.types'
import type { BuiltFlow } from './built'
import { recipes } from './recipes'

/**
 * FLOW-109: the store's Klaviyo lists, for a flow that starts when someone
 * joins one. Read only, for the page: Save reads the chosen list again.
 */
export type StartLists = {
  lists: { id: string; name: string }[]
  /** The list chosen before, the one the store's popup uses, or the only one. */
  preferred: string | null
  /** Why the lists could not be read, in the owner's words. */
  error?: string
  /** The store has more lists than these. */
  more?: true
}

/** Null: this flow starts from an event, or it is saved already. */
export async function startLists(
  db: SupabaseClient<Database>,
  tenantId: string,
  flow: BuiltFlow
): Promise<StartLists | null> {
  if (
    recipes[flow.kind].starts !== null ||
    flow.ready !== flow.emails.length ||
    flow.save?.state === 'saved' ||
    flow.save?.state === 'saving'
  )
    return null
  const live = await liveKlaviyoClient(db, tenantId, process.env, 6_000)
  if ('error' in live)
    return {
      lists: [],
      preferred: null,
      error:
        live.error === 'Klaviyo is not connected live.'
          ? 'Connect your own Klaviyo account to save a flow there.'
          : live.error
    }
  const [read, popups] = await Promise.all([
    readKlaviyoLists(live.client, flow.save?.list),
    // Only a suggestion: without the popups the owner chooses.
    listBrandPopups(db, tenantId).catch(() => [])
  ])
  if (read.error)
    return {
      lists: [],
      preferred: null,
      error: `${read.error} Reload this page to try again.`
    }
  const lists = read.lists.map(({ id, name }) => ({ id, name }))
  // A save that stopped halfway goes on with the list the owner chose.
  const used = [
    flow.save?.list,
    ...popups
      .filter(({ popup }) => popup.status === 'published')
      .map(({ popup }) => popup.content.list?.id)
  ].find((id) => lists.some((l) => l.id === id))
  return {
    lists,
    preferred: used ?? (lists.length === 1 && !read.more ? lists[0]!.id : null),
    ...(read.more ? { more: true as const } : {})
  }
}
