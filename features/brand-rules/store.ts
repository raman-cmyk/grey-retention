import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { untyped } from '@/features/popups/data'
import type { Database } from '@/lib/supabase/database.types'
import type { OwnerRule, RuleAnswer } from './words'

type Db = SupabaseClient<Database>
export const ownerRuleSource = 'owner_rule'

/** The owner's rules in use, the oldest first. A failed read throws. */
export async function readOwnerRules(
  db: Db,
  tenantId: string
): Promise<OwnerRule[]> {
  const { data, error } = await untyped(db)
    .from('agent_memory_rules')
    .select('id,kind,rule,blocked_words,revision')
    .eq('tenant_id', tenantId)
    .eq('source', ownerRuleSource)
    .eq('status', 'active')
    .order('created_at', { ascending: true })
    .limit(40)
  // The app can be live a moment before its migration: no column, no rules.
  if (error?.code === '42703') return []
  if (error) throw error
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    kind: r.kind === 'do' ? 'do' : 'dont',
    rule: String(r.rule),
    words: Array.isArray(r.blocked_words) ? r.blocked_words.map(String) : [],
    revision: Number(r.revision)
  }))
}

/** What he said no to, or removed: GROS does not offer it again. */
export async function readTurnedDown(
  db: Db,
  tenantId: string
): Promise<string[]> {
  const { data, error } = await untyped(db)
    .from('agent_memory_rules')
    .select('rule')
    .eq('tenant_id', tenantId)
    .eq('source', ownerRuleSource)
    .eq('status', 'retired')
    .order('updated_at', { ascending: false })
    .limit(30)
  if (error) throw error
  return ((data ?? []) as { rule: string }[]).map((r) => r.rule)
}

/** For a rewrite of his words: never made without his rules. */
export async function rulesToWrite(db: Db, tenantId: string) {
  return readOwnerRules(db, tenantId).catch(() => {
    throw new Error('Your do’s and don’ts could not be read. Try again.')
  })
}

/** For a chat: a read that fails leaves the rules out, never the answer. */
export async function rulesForChat(db: Db, tenantId: string) {
  const [rules, turnedDown] = await Promise.all([
    readOwnerRules(db, tenantId).catch(() => []),
    readTurnedDown(db, tenantId).catch(() => [])
  ])
  return { rules, turnedDown }
}

const keyOf = (tenantId: string, offer: string) =>
  `owner-rule:${tenantId}:${offer}`

/** What the owner answered to the offers in a saved conversation. */
export async function readRuleAnswers(
  db: Db,
  tenantId: string,
  offers: readonly string[]
): Promise<Record<string, RuleAnswer>> {
  if (!offers.length) return {}
  const { data, error } = await untyped(db)
    .from('agent_memory_rules')
    .select('idempotency_key,status')
    .eq('tenant_id', tenantId)
    .in(
      'idempotency_key',
      offers.map((id) => keyOf(tenantId, id))
    )
  if (error) throw error
  return Object.fromEntries(
    ((data ?? []) as { idempotency_key: string; status: string }[]).map((r) => [
      r.idempotency_key.split(':').at(-1)!,
      r.status === 'active' ? 'kept' : 'no'
    ])
  )
}
