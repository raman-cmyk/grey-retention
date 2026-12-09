import 'server-only'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { requireRequestContext } from '@/features/auth/application/request-context'

const amount = z.coerce.number().int().nonnegative()
export const storeControlsSchema = z.object({
  storeId: z.uuid(),
  brand: z
    .object({
      name: z.string(),
      domain: z.string(),
      revision: z.number(),
      approvedRevision: z.number().nullable()
    })
    .nullable(),
  cycle: z
    .object({
      id: z.uuid(),
      allocationMicro: amount,
      dailyMicro: amount,
      usedMicro: amount,
      reservedMicro: amount,
      endsAt: z.string(),
      emailLimit: z.number().nullable(),
      emailsUsed: z.number()
    })
    .nullable(),
  jobs: z.array(
    z.object({
      id: z.uuid(),
      kind: z.string(),
      status: z.string(),
      attempt: z.number(),
      errorCode: z.string().nullable(),
      updatedAt: z.string()
    })
  ),
  notes: z.array(
    z.object({
      id: z.coerce.number(),
      body: z.string(),
      createdAt: z.string(),
      actor: z.string().nullable()
    })
  )
})
export type StoreControls = z.infer<typeof storeControlsSchema>

/** Explicit overlay until generated types include the additive migration. */
export type StoreControlRpc = (
  name: string,
  args: Record<string, unknown>
) => PromiseLike<{
  data: unknown
  error: { code?: string; message?: string } | null
}>

export async function readStoreControls(
  store: string
): Promise<StoreControls | null> {
  await requireRequestContext('admin')
  if (!z.uuid().safeParse(store).success) return null
  const db = await createClient()
  if (!db) return null
  const rpc = db.rpc.bind(db) as unknown as StoreControlRpc
  const result = await rpc('admin_store_controls', { store })
  if (result.error) return null
  const parsed = storeControlsSchema.safeParse(result.data)
  return parsed.success && parsed.data.storeId === store ? parsed.data : null
}
