import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import type { Database } from '@/lib/supabase/database.types'
import {
  maxExamples,
  sentChoices,
  type EmailExample,
  type SentChoice
} from './examples'

/**
 * BDI-002: reads of the example emails (`brand_email_examples`) and of the
 * sent emails the owner can mark (the stored Klaviyo history's `sent`).
 * Both tables are readable by the workspace's active members; the caller
 * passes the member's own client (the page) or the worker's (the store,
 * after it checked the workspace). A failed read throws.
 */

type Db = SupabaseClient<Database>

/**
 * The table until the generated types are refreshed (`pnpm
 * supabase:types` after the migration is applied); reads only.
 */
type ExamplesDatabase = Database & {
  public: {
    Tables: {
      brand_email_examples: {
        Row: {
          id: string
          tenant_id: string
          source: string
          ref: string
          subject: string | null
          sent_at: string | null
          verdict: string
          reason: string
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
    }
  }
}

const exampleRow = z.object({
  id: z.string(),
  ref: z.string(),
  subject: z.string().nullable(),
  sent_at: z.string().nullable(),
  verdict: z.enum(['like', 'never']),
  reason: z.string()
})

export async function readEmailExamples(
  db: Db,
  tenantId: string
): Promise<EmailExample[]> {
  const { data, error } = await (
    db as unknown as SupabaseClient<ExamplesDatabase>
  )
    .from('brand_email_examples')
    .select('id,ref,subject,sent_at,verdict,reason')
    .eq('tenant_id', tenantId)
    .order('updated_at', { ascending: false })
    .limit(maxExamples)
  if (error) throw error
  return (data ?? []).flatMap((row) => {
    const r = exampleRow.safeParse(row)
    return r.success
      ? [
          {
            id: r.data.id,
            ref: r.data.ref,
            subject: r.data.subject,
            sentAt: r.data.sent_at,
            verdict: r.data.verdict,
            reason: r.data.reason
          }
        ]
      : []
  })
}

const sentRow = z.looseObject({
  id: z.string().regex(/^[A-Za-z0-9]{1,64}$/),
  subject: z.string().max(300).nullable(),
  sentAt: z.iso.datetime({ offset: true })
})

/**
 * The stored history's sent emails: every id (to tell which examples the
 * writers still read) and the ones the owner can mark, newest first.
 */
export async function readSentEmails(
  db: Db,
  tenantId: string
): Promise<{ ids: Set<string>; choices: SentChoice[] }> {
  const { data, error } = await db
    .from('klaviyo_history')
    .select('sent:snapshot->sent')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) throw error
  const sent = (data as { sent?: unknown } | null)?.sent
  const rows = Array.isArray(sent)
    ? sent.flatMap((e) => {
        const r = sentRow.safeParse(e)
        return r.success ? [r.data] : []
      })
    : []
  return { ids: new Set(rows.map((e) => e.id)), choices: sentChoices(rows) }
}
