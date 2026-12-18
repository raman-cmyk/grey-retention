import { z } from 'zod'
import { brandDesignIcons } from '@/features/client-design/brand-kit'
import { untyped } from '@/features/popups/data'
import { createServiceClient } from '@/lib/supabase/service'

const key = z.object({ id: z.uuid(), appearance: z.enum(['light', 'dark']) })

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string; appearance: string }> }
) {
  const input = key.safeParse(await context.params)
  const db = createServiceClient()
  if (!input.success || !db) return new Response(null, { status: 404 })
  const field =
    input.data.appearance === 'light' ? 'icon_light_path' : 'icon_dark_path'
  const row = await untyped(db)
    .from('brand_design_socials')
    .select('icon_light_path,icon_dark_path')
    .eq('id', input.data.id)
    .maybeSingle()
  const path = (row.data as Record<string, string | null> | null)?.[field]
  const download =
    path && (await db.storage.from(brandDesignIcons).download(path))
  if (!download || download.error || !download.data)
    return new Response(null, { status: 404 })
  return new Response(download.data, {
    headers: {
      'Content-Type': 'image/png',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=300'
    }
  })
}
