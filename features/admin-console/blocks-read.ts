import 'server-only'
import { blockExamples } from './block-examples'
import { libraryCommand } from '@/features/email/block-library/crawl-data'
import { z } from 'zod'
import { drawInBrand } from '@/features/email/block-library/screen-read'
import { blockTypes } from '@/features/email/blocks/catalog'
import { parseBlueprint } from '@/features/email/design-engine/blueprint'
import { blockKinds } from '@/features/email/design-engine/blocks'
import {
  testBrand,
  testProducts
} from '@/features/email/design-engine/golden/brand'
import { toSafePreview } from '@/features/email/generation/to-safe-preview'
import { createClient } from '@/lib/supabase/server'

/**
 * ADM-TEMPLATES (owner pick 12): the shared email block library for the
 * admin. One page of blocks (filtered by kind and state) from
 * `admin_library_blocks`, each drawn in a made-up sample brand (never a
 * real store's look, and a block holds no competitor words or pictures),
 * so the admin sees what GROS builds with. Stores' own blocks are only
 * counted.
 */

export const blockStates = ['in_use', 'retired', 'failed'] as const
export type BlockState = (typeof blockStates)[number]

const kind = z.enum(blockKinds)
const family = z.enum(blockTypes as [string, ...string[]]).nullable()

export const blockLibrarySchema = z.object({
  super: z.boolean(),
  perPage: z.number().int(),
  total: z.number().int(),
  counts: z.object({
    inUse: z.number().int(),
    retired: z.number().int(),
    failed: z.number().int(),
    private: z.number().int()
  }),
  kinds: z.record(z.string(), z.number().int()),
  categories: z
    .array(
      z.object({
        key: z.string(),
        name: z.string(),
        kind: z.enum(blockKinds),
        count: z.number().int()
      })
    )
    .optional(),
  blocks: z.array(
    z.object({
      id: z.uuid(),
      kind,
      family,
      categoryKey: z.string().nullable().optional(),
      categoryName: z.string().nullable().optional(),
      uses: z.number().int(),
      brands: z.number().int(),
      emailTypes: z.array(z.string()),
      industries: z.array(z.string()),
      failure: z.string().nullable(),
      retiredReason: z.string().nullable(),
      retiredAt: z.string().nullable(),
      retiredBy: z.string().nullable(),
      createdAt: z.string(),
      updatedAt: z.string()
    })
  )
})
export type BlockLibrary = z.infer<typeof blockLibrarySchema>
export type AdminBlock = BlockLibrary['blocks'][number] & {
  /** The block drawn in the sample brand, made safe; null when it cannot be drawn. */
  html: string | null
  exampleHtml?: string | null
}
export type BlockLibraryView = Omit<BlockLibrary, 'blocks'> & {
  blocks: AdminBlock[]
}

/** The sample brand blocks are drawn in: made up, like the golden tests'. */
const sampleBrand = { ...testBrand, name: 'Sample brand' }

export async function readBlockLibrary(filter: {
  kind: string | null
  state: BlockState
  page: number
  category?: string | null
  search?: string
}): Promise<BlockLibraryView | null> {
  const db = await createClient()
  if (!db) return null
  let data: unknown
  try {
    data = await libraryCommand(db, 'admin_section_library', {
      ...(filter.kind ? { kind_filter: filter.kind } : {}),
      state: filter.state,
      page: filter.page,
      category_filter: filter.category ?? null,
      search_text: filter.search ?? ''
    })
  } catch {
    return null
  }
  const parsed = blockLibrarySchema.safeParse(data)
  if (!parsed.success) return null
  const ids = parsed.data.blocks.map((b) => b.id)
  // The operator's read policy lets a platform admin read the blueprints.
  const prints = new Map<string, unknown>()
  if (ids.length) {
    const { data: rows, error: e } = await db
      .from('library_blocks')
      .select('id,blueprint')
      .in('id', ids)
      .is('tenant_id', null)
    if (e) return null
    for (const r of rows ?? []) prints.set(r.id, r.blueprint)
  }
  const examples = await blockExamples(db, ids)
  return {
    ...parsed.data,
    blocks: parsed.data.blocks.map((b) => ({
      ...b,
      html: drawn(prints.get(b.id)),
      exampleHtml: examples.get(b.id) ?? null
    }))
  }
}

function drawn(raw: unknown): string | null {
  if (raw === undefined) return null
  const bp = parseBlueprint(raw)
  if (!bp.ok) return null
  const html = drawInBrand(bp.blueprint, sampleBrand, testProducts.slice(0, 6))
  return html ? (toSafePreview(html)?.html ?? null) : null
}
