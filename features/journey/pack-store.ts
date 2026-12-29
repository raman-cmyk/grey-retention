import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { designPack, publishedPacks } from '@/features/design-packs/data'
import type { DesignPack, PackEmail } from '@/features/design-packs/model'
import { untyped } from '@/features/popups/data'
import { createServiceClient } from '@/lib/supabase/service'
import type { Database } from '@/lib/supabase/database.types'
import { packOf, type Pack } from './packs'

export type PackChoice = {
  /** One of the simple styles (FLOW-105). */
  pack: Pack | null
  /** A pack of real emails made in the GROS admin (PACK-001). */
  designs: DesignPack | null
  /** The choice could not be read. */
  failed: boolean
}

/** The one look the store chose, whichever kind it is. */
export async function chosenPack(
  db: SupabaseClient<Database>,
  tenantId: string
): Promise<PackChoice> {
  const failed = { pack: null, designs: null, failed: true }
  const read = await untyped(db)
    .from('journey_settings')
    .select('design_pack,design_pack_id')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (read.error) return failed
  const id = read.data?.design_pack_id
  if (typeof id !== 'string')
    return {
      pack: packOf(read.data?.design_pack),
      designs: null,
      failed: false
    }
  const service = createServiceClient()
  const designs = service
    ? await designPack(service, id).catch(() => null)
    : null
  return designs ? { pack: null, designs, failed: false } : failed
}

/**
 * The pack a store that has not chosen yet sees its flows in: the first one
 * shown to stores, or null when there is none.
 */
export async function firstPack(): Promise<DesignPack | null> {
  const service = createServiceClient()
  if (!service) return null
  const [pack] = await publishedPacks(service).catch(() => [])
  return pack ?? null
}

/** FLOW-LOOK-001: the look a store sees flows in before they are built. */
export type FlowLook = { pack: Pack | null; emails: PackEmail[] }
export async function flowLook(
  db: SupabaseClient<Database>,
  tenantId: string
): Promise<FlowLook> {
  const { pack, designs, failed } = await chosenPack(db, tenantId)
  const example = failed || pack || designs ? null : await firstPack()
  return { pack, emails: (designs ?? example)?.emails ?? [] }
}
