import 'server-only'
import type { createClient } from '@/lib/supabase/server'

type Db = NonNullable<Awaited<ReturnType<typeof createClient>>>

/**
 * CAMP-MONTH-001: the plan he looks at is still the newest of its chat, or
 * the newest is this same press again. Otherwise GROS or another window
 * changed it, and saving would silently undo that.
 */
export async function planIsCurrent(
  db: Db,
  tenantId: string,
  chat: string,
  version: string,
  request: string
) {
  const { data, error } = await db
    .from('chat_messages')
    .select('id,evidence')
    .eq('tenant_id', tenantId)
    .eq('conversation_id', chat)
    .eq('role', 'assistant')
    .like('body', '%"campaignUi"%')
    .order('message_index', { ascending: false })
    .limit(20)
  if (error) return false
  const place = data.findIndex((m) => m.id === version)
  // Newer answers without a plan do not count.
  const newer = place < 0 ? data : data.slice(0, place)
  return newer.every((m) => {
    const evidence = m.evidence
    return (
      !!evidence &&
      typeof evidence === 'object' &&
      'request' in evidence &&
      evidence.request === request
    )
  })
}
export const planChanged =
  'This plan changed in the meantime. Look at the new one first.'
