import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import type { BrandBookContent } from '@/features/brand/onboarding/brand-book'
import { ownStoreSource } from '@/features/brand/onboarding/store-source'
import { readGuidelineFiles } from '@/features/brand/data/guidelines-store'
import { workspaceSnapshot } from './workspace'

/** Tenant identity comes from the authenticated request, never the form. */
export async function readBrandWorkspace(
  db: SupabaseClient<Database>,
  context: ClientRequestContext
) {
  if (context.tenantRole !== 'owner' && context.tenantRole !== 'admin')
    throw new Error('brand_editor_required')
  const tenantId = context.tenantId
  const [store, book, files] = await Promise.all([
    ownStoreSource(db).read(tenantId),
    db
      .from('brand_books')
      .select('version,content')
      .eq('tenant_id', tenantId)
      .order('version', { ascending: false })
      .limit(1)
      .maybeSingle(),
    readGuidelineFiles(db, tenantId)
  ])
  if (book.error) throw book.error
  if (!book.data) throw new Error('brand_book_required')
  return workspaceSnapshot({
    tenantId,
    store,
    book: book.data.content as unknown as BrandBookContent,
    bookVersion: book.data.version,
    guidelines: files.files
  })
}

/** Reference visibility follows GROS's existing subscriptions, hide list and age rules. */
export async function readBrandReference(
  db: SupabaseClient<Database>,
  context: ClientRequestContext,
  chosen: string,
  now = Date.now()
) {
  if (context.tenantRole !== 'owner' && context.tenantRole !== 'admin')
    throw new Error('brand_editor_required')
  const { z } = await import('zod')
  z.uuid().parse(chosen)
  const { readReferenceRows, toReferences } =
    await import('@/features/email/build/reference-source')
  const rows = await readReferenceRows(db, context.tenantId, now, chosen)
  if (
    !toReferences(rows, { now, timezone: context.timezone }).emails.some(
      (e) => e.id === chosen
    )
  )
    throw new Error('reference_not_available')
  const email = await db
    .from('competitor_emails')
    .select('inbox_message_id')
    .eq('id', chosen)
    .maybeSingle()
  if (email.error) throw email.error
  if (!email.data?.inbox_message_id) throw new Error('reference_not_available')
  const read = await db
    .from('inbox_blueprints')
    .select('blueprint,state,version')
    .eq('inbox_message_id', email.data.inbox_message_id)
    .maybeSingle()
  if (read.error) throw read.error
  if (read.data?.state !== 'ready') throw new Error('reference_not_ready')
  const { checkStored } = await import('@/features/email/design-engine/stored')
  const parsed = checkStored(read.data.blueprint)
  if (!parsed.ok) throw new Error('reference_not_ready')
  return { id: chosen, version: read.data.version, blueprint: parsed.blueprint }
}
