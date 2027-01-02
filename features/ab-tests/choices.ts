import 'server-only'
import { z } from 'zod'
import { builtFlow, builtFlows, type BuiltFlow } from '@/features/journey/built'
import type { DiscountCode } from '@/features/offers/source'
import { untyped } from '@/features/popups/data'
import { createServiceClient } from '@/lib/supabase/service'
import { choiceOf, storedIdea, type Choice, type Idea } from './ideas'
import { flowCodes, flowTestRows, type Db } from './store'

/** Why a flow cannot get a test now, in the owner's words. */
export function notTestable(flow: BuiltFlow): string | null {
  if (flow.save?.held || flow.save?.state === 'saved')
    return 'Already in Klaviyo without a test'
  if (!flow.emails.length || flow.ready !== flow.emails.length)
    return 'Not every email is ready'
  return null
}

export type Choices = {
  /** The codes a flow may carry; null: not readable. */
  codes: DiscountCode[] | null
  open: Choice[]
  /** The other flows GROS built, and why not. */
  closed: { id: string; name: string; why: string; test?: string }[]
}

/** Which of the store's flows can get a test, and which tests. */
export async function testChoices(db: Db, tenantId: string): Promise<Choices> {
  const service = createServiceClient()
  const [flows, rows, codes] = await Promise.all([
    builtFlows(db, tenantId),
    flowTestRows(db, tenantId),
    service ? flowCodes(service, tenantId) : null
  ])
  const out: Choices = { codes, open: [], closed: [] }
  await Promise.all(
    flows.map(async (flow) => {
      const { id, name } = flow
      const test = rows.find((r) => r.flow_id === id && !r.ended_at)
      const why = test ? 'Has a test' : notTestable(flow)
      if (why)
        return out.closed.push({
          id,
          name,
          why,
          ...(test ? { test: test.id } : {})
        })
      // The list leaves the designs out.
      const full = await builtFlow(db, tenantId, id)
      if (full) out.open.push(choiceOf(full, codes))
    })
  )
  // Read side by side; shown in the order of the flows.
  const place = (id: string) => flows.findIndex((f) => f.id === id)
  out.open.sort((a, b) => place(a.flow.id) - place(b.flow.id))
  out.closed.sort((a, b) => place(a.id) - place(b.id))
  return out
}

const keptMs = 30 * 24 * 60 * 60_000
export async function keptIdeas(
  db: Db,
  tenantId: string
): Promise<{ ideas: Idea[]; at: string } | null> {
  const { data, error } = await untyped(db)
    .from('ab_test_ideas')
    .select('ideas,created_at')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  const read = z.array(storedIdea).safeParse(data?.ideas)
  // Numbers this old say nothing about today.
  const old = Date.now() - Date.parse(String(data?.created_at)) > keptMs
  return !error && read.success && !old
    ? { ideas: read.data, at: String(data?.created_at) }
    : null
}
