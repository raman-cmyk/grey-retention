'use server'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { observerAllowed } from '@/features/competitors/inbox/observer-access'
import { originalPreviews } from '@/features/competitors/inbox/original-previews'
import { originalPreviewHtml } from '@/features/competitors/inbox/original-preview-html'
import { emailFormat } from '@/features/competitors/library/reference-library/model'
import { maxAgeDays } from '@/features/email/build/reference'
import { designScore, type DesignSearchResult } from './design-model'

/** Real originals are searchable immediately, before background section tagging. */
export async function searchCampaignDesigns(
  input: unknown
): Promise<DesignSearchResult> {
  const context = await requireRequestContext('client')
  const query = z.string().trim().max(120).safeParse(input)
  if (!query.success)
    return {
      items: [],
      error: 'Use up to 120 characters to describe your campaign.'
    }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { items: [], error: 'Sign in to search your campaign library.' }
  try {
    const [subscriptions, hidden] = await Promise.all([
      db
        .from('competitor_subscriptions')
        .select('capture_id')
        .eq('tenant_id', context.tenantId)
        .eq('active', true)
        .limit(50),
      db
        .from('competitor_hidden')
        .select('capture_id')
        .eq('tenant_id', context.tenantId)
    ])
    if (subscriptions.error || hidden.error) throw Error('Library unavailable')
    const excluded = new Set(hidden.data.map((h) => h.capture_id))
    const ids = subscriptions.data
      .map((s) => s.capture_id)
      .filter((id) => !excluded.has(id))
    if (!ids.length) return { items: [], error: null }
    const result = await db
      .from('competitor_emails')
      .select(
        'id,capture_id,external_id,subject,text_content,inbox_message_id,synthetic,format_override'
      )
      .in('capture_id', ids)
      .eq('synthetic', false)
      .not('inbox_message_id', 'is', null)
      .is('removed_at', null)
      .gte(
        'received_at',
        new Date(Date.now() - maxAgeDays * 86400000).toISOString()
      )
      .order('received_at', { ascending: false })
      .order('id')
      .limit(400)
    if (result.error) throw result.error
    const ranked = (await observerAllowed(result.data))
      .map((row) => ({
        row,
        score: designScore(
          query.data,
          row.subject ?? '',
          row.text_content ?? ''
        )
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6)
      .map((x) => x.row)
    if (!ranked.length) return { items: [], error: null }
    // Load large email markup only for the six relevant, authorized previews.
    const [brands, markup, originals] = await Promise.all([
      db
        .from('competitor_captures')
        .select('id,brand_name,domain')
        .in('id', [...new Set(ranked.map((r) => r.capture_id))]),
      db
        .from('competitor_emails')
        .select('id,safe_html')
        .in(
          'id',
          ranked.map((row) => row.id)
        )
        .is('removed_at', null),
      originalPreviews(ranked)
    ])
    if (brands.error || markup.error) throw Error('Library unavailable')
    return {
      items: ranked
        .filter((row) => markup.data.some((m) => m.id === row.id))
        .map((row) => {
          const brand = brands.data.find((b) => b.id === row.capture_id)
          const original = originals.get(row.inbox_message_id ?? '')
          const safe_html =
            markup.data.find((m) => m.id === row.id)?.safe_html ?? null
          return {
            id: row.id,
            subject: row.subject || 'Untitled email',
            source:
              brand?.brand_name || brand?.domain || 'Your competitor library',
            channel:
              emailFormat({
                ...row,
                safe_html,
                original_format: original?.format
              }) === 'text'
                ? 'email_text'
                : 'email_design',
            html: originalPreviewHtml(original?.html ?? safe_html ?? ''),
            text: row.text_content ?? ''
          }
        }),
      error: null
    }
  } catch {
    return {
      items: [],
      error: 'Could not search your campaign library. Try again.'
    }
  }
}
