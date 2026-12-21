import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { SetupDb } from './setup-store'
export const smsDraftSchema = z.object({
  id: z.uuid(),
  tenant_id: z.uuid(),
  actor_id: z.uuid(),
  setup_id: z.uuid(),
  position: z.number().int(),
  title: z.string(),
  goal: z.string(),
  send_at: z.string(),
  timezone: z.string(),
  body: z.string(),
  segment_id: z.string().nullable(),
  klaviyo_draft_attempt: z.uuid().nullish(),
  klaviyo_campaign_id: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,64}$/)
    .nullish(),
  revision: z.number().int().positive(),
  created_at: z.string(),
  updated_at: z.string()
})
export class SmsDraftFailure extends Error {
  constructor(
    message: string,
    public status = 503
  ) {
    super(message)
  }
}
export type SmsDraft = z.infer<typeof smsDraftSchema>
type DB = {
  public: {
    Tables: {
      campaign_sms_drafts: {
        Row: SmsDraft
        Insert: never
        Update: never
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
export const smsTable = (db: SetupDb) =>
  (db as unknown as SupabaseClient<DB>).from('campaign_sms_drafts')
export async function readSmsDrafts(
  db: SetupDb,
  tenant: string,
  actor: string,
  setup: string
) {
  const r = await smsTable(db)
    .select('*')
    .eq('tenant_id', tenant)
    .eq('actor_id', actor)
    .eq('setup_id', setup)
    .order('position')
    .limit(16)
  if (r.error)
    throw new SmsDraftFailure(
      'SMS drafts could not be read. Your saved plan is unchanged.'
    )
  return z.array(smsDraftSchema).parse(r.data ?? [])
}
export async function saveSmsDraft(
  db: SetupDb,
  tenant: string,
  actor: string,
  input: { id: string; revision: number; body: string; segment: string | null }
) {
  const rpc = db.rpc.bind(db) as unknown as (
    name: 'save_campaign_sms_draft',
    args: {
      t: string
      target: string
      expected: number
      copy_text: string
      segment: string | null
    }
  ) => PromiseLike<{ error: { code?: string } | null }>
  const r = await rpc('save_campaign_sms_draft', {
    t: tenant,
    target: input.id,
    expected: input.revision,
    copy_text: input.body,
    segment: input.segment
  })
  if (r.error)
    throw new SmsDraftFailure(
      r.error.code === 'PT409'
        ? 'This SMS draft changed. Reopen its saved version.'
        : 'The SMS draft could not be saved. Reopen it and try again.',
      r.error.code === 'PT409' ? 409 : r.error.code === '42501' ? 403 : 503
    )
  return readSmsDraft(db, tenant, actor, input.id)
}
export async function readSmsDraft(
  db: SetupDb,
  tenant: string,
  actor: string,
  id: string
) {
  const row = await smsTable(db)
    .select('*')
    .eq('tenant_id', tenant)
    .eq('actor_id', actor)
    .eq('id', id)
    .maybeSingle()
  if (row.error || !row.data)
    throw new SmsDraftFailure(
      'The SMS draft could not be read. Reopen the saved setup.',
      row.error ? 503 : 404
    )
  return smsDraftSchema.parse(row.data)
}
