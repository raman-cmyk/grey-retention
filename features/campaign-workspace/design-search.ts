'use server'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { observerAllowed } from '@/features/inbox/observer-access'
import { maxAgeDays } from '@/features/studio/reference'
import { createServiceClient } from '@/lib/supabase/service'
import {
  anyEmailTerms,
  anyHolidayTerms,
  likeTerms,
  holidayTerms
} from './holiday-match'
import { designScore, type DesignSearchResult } from './design-model'
import {
  designsNaming,
  emailColumns,
  holidayEnough,
  holidayShown,
  previewDesigns
} from './design-find'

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
      .select(emailColumns)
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
    return { items: await previewDesigns(db, ranked), error: null }
  } catch {
    return {
      items: [],
      error: 'Could not search your campaign library. Try again.'
    }
  }
}

/**
 * CAMP-HOLIDAY-001: designs for the holiday clicked on the calendar. The
 * same emails the owner may already build from (followed brands, his niche,
 * the email library of his industry), so a chosen one is never refused
 * later by `readReferenceOriginal`. Other holidays only fill a thin list.
 */
export async function searchHolidayDesigns(
  input: unknown,
  on?: unknown
): Promise<DesignSearchResult> {
  const holiday = z.string().trim().min(1).max(500).safeParse(input)
  if (!holiday.success)
    return { items: [], error: 'Choose a holiday on the calendar.' }
  const date = z.iso.date().safeParse(on)
  return findDesigns(
    holidayTerms(holiday.data, date.success ? date.data : ''),
    anyHolidayTerms
  )
}

/**
 * CAMP-SEND-001: the same places, for the email he is sending. GROS-ASK-004:
 * by the words GROS gives for it, so any email finds designs, not only a kind
 * on a list.
 */
export async function searchLikeDesigns(
  input: unknown
): Promise<DesignSearchResult> {
  const like = z.string().max(500).safeParse(input)
  if (!like.success)
    return { items: [], error: 'Say what your email is about.' }
  const found = await findDesigns(likeTerms(like.data), anyEmailTerms)
  if (found.error || found.items.length >= holidayEnough) return found
  // Never an empty step while a brand he follows has emails to choose from.
  const latest = await searchCampaignDesigns('')
  const seen = new Set(found.items.map(({ id }) => id))
  return {
    items: [
      ...found.items,
      ...latest.items
        .filter((d) => d.channel === 'email_design' && !seen.has(d.id))
        .map((design) => ({ ...design, otherHoliday: true as const }))
    ].slice(0, holidayShown),
    error: null
  }
}

async function findDesigns(
  terms: string[],
  fill: string[]
): Promise<DesignSearchResult> {
  const context = await requireRequestContext('client')
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { items: [], error: 'Sign in to search your campaign library.' }
  return designsNaming(terms, fill, {
    db,
    tenant: context.tenantId,
    service: createServiceClient()
  })
}
