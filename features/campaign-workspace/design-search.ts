'use server'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { observerAllowed } from '@/features/inbox/observer-access'
import { originalPreviews } from '@/features/inbox/original-previews'
import { originalPreviewHtml } from '@/features/inbox/original-preview-html'
import { emailFormat } from '@/features/library/reference-library/model'
import { maxAgeDays } from '@/features/studio/reference'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { createServiceClient } from '@/lib/supabase/service'
import { escapeHtml } from '@/features/blocks/render'
import { readCatalogNiche } from '@/features/admin-email-catalog/references'
import {
  readCompetitorSuggestions,
  readWorkspaceNiche
} from '@/features/onboarding/suggested-competitors'
import {
  anyEmailTerms,
  anyHolidayTerms,
  likeTerms,
  holidayRank,
  holidayTerms,
  termFilter
} from './holiday-match'
import {
  designScore,
  type CampaignDesign,
  type DesignSearchResult
} from './design-model'

type Db = SupabaseClient<Database>
type EmailRow = {
  id: string
  capture_id: string
  external_id: string
  subject: string | null
  text_content: string
  inbox_message_id: string | null
  synthetic: boolean
  format_override: string | null
}
const emailColumns =
  'id,capture_id,external_id,subject,text_content,inbox_message_id,synthetic,format_override'

/** Load large email markup only for the few relevant, authorized previews. */
async function previewDesigns(
  db: Db,
  rows: EmailRow[]
): Promise<CampaignDesign[]> {
  if (!rows.length) return []
  const [brands, markup, originals] = await Promise.all([
    db
      .from('competitor_captures')
      .select('id,brand_name,domain')
      .in('id', [...new Set(rows.map((r) => r.capture_id))]),
    db
      .from('competitor_emails')
      .select('id,safe_html')
      .in(
        'id',
        rows.map((row) => row.id)
      )
      .is('removed_at', null),
    originalPreviews(rows)
  ])
  if (brands.error || markup.error) throw Error('Library unavailable')
  return rows
    .filter((row) => markup.data.some((m) => m.id === row.id))
    .map((row) => {
      const brand = brands.data.find((b) => b.id === row.capture_id)
      const original = originals.get(row.inbox_message_id ?? '')
      const safe_html =
        markup.data.find((m) => m.id === row.id)?.safe_html ?? null
      return {
        id: row.id,
        subject: row.subject || 'Untitled email',
        source: brand?.brand_name || brand?.domain || 'Your competitor library',
        channel:
          emailFormat({
            ...row,
            safe_html,
            original_format: original?.format
          }) === 'text'
            ? 'email_text'
            : 'email_design',
        html: originalPreviewHtml(original?.html ?? safe_html ?? ''),
        text: row.text_content
      }
    })
}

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

const holidayShown = 8
/** With this many of the asked holiday or kind, no other is needed. */
const holidayEnough = 4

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

/** The designs that name `terms`, then `fill` when those are too few. */
async function findDesigns(
  terms: string[],
  fill: string[]
): Promise<DesignSearchResult> {
  const context = await requireRequestContext('client')
  const tenant = context.tenantId
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { items: [], error: 'Sign in to search your campaign library.' }
  try {
    const service = createServiceClient()
    const [subscriptions, hidden] = await Promise.all([
      db
        .from('competitor_subscriptions')
        .select('capture_id')
        .eq('tenant_id', tenant)
        .eq('active', true)
        .limit(50),
      db.from('competitor_hidden').select('capture_id').eq('tenant_id', tenant)
    ])
    if (subscriptions.error || hidden.error) throw Error('Library unavailable')
    const excluded = new Set(hidden.data.map((h) => h.capture_id))
    const followed = subscriptions.data
      .map((s) => s.capture_id)
      .filter((id) => !excluded.has(id))
    // The niche and the library add designs; failing to read them never
    // hides what the owner follows.
    const niche = service
      ? await readWorkspaceNiche(db, tenant).catch(() => null)
      : null
    const [suggested, catalog] = await Promise.all([
      service && niche
        ? readCompetitorSuggestions(db, tenant, {
            service,
            niche: Promise.resolve(niche)
          }).catch(() => [])
        : [],
      service && niche?.live && niche.industry !== 'other'
        ? readCatalogNiche(service, niche.industry).catch(() => null)
        : null
    ])
    const near = [...new Set(suggested.map((s) => s.captureId))].filter(
      (id) => !excluded.has(id) && !followed.includes(id)
    )
    const readColumn = async (client: Db, ids: string[], filter: string) => {
      if (!ids.length) return []
      const result = await client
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
        .or(filter)
        .order('received_at', { ascending: false })
        .order('id')
        .limit(100)
      if (result.error) throw result.error
      return observerAllowed(result.data)
    }
    // Each column has its own limit, so emails that only mention the holiday
    // in passing never crowd out the ones named after it.
    const read = async (
      client: Db,
      ids: string[],
      terms: string[],
      columns: string[]
    ) => {
      const found = await Promise.all(
        columns.map((column) =>
          readColumn(client, ids, termFilter(terms, column))
        )
      )
      return [...new Map(found.flat().map((row) => [row.id, row])).values()]
    }
    /** The best `room` designs for these terms that are not `seen` yet. */
    const find = async (
      terms: string[],
      columns: string[],
      room: number,
      seen: Set<string>
    ) => {
      if (!terms.length || room < 1) return []
      const body = columns.includes('text_content')
      const [own, others] = await Promise.all([
        read(db, followed, terms, columns),
        service ? read(service, near, terms, columns).catch(() => []) : []
      ])
      const ranked = [
        ...own.map((row) => ({ from: 'own' as const, row, id: row.id })),
        ...(catalog?.items ?? [])
          .filter((item) => item.catalog?.canUseDesign)
          .map((item) => ({ from: 'catalog' as const, item, id: item.id })),
        ...others.map((row) => ({ from: 'near' as const, row, id: row.id }))
      ]
        .map((found) => ({
          found,
          rank:
            found.from === 'catalog'
              ? holidayRank(
                  terms,
                  `${found.item.title} ${found.item.catalog?.moment ?? ''}`
                )
              : holidayRank(
                  terms,
                  found.row.subject ?? '',
                  body ? found.row.text_content : ''
                )
        }))
        .filter((x) => x.rank > 0 && !seen.has(x.found.id))
        .sort((a, b) => b.rank - a.rank)
        // A few more than fit: plain text emails are dropped below.
        .slice(0, room + 4)
        .map((x) => x.found)
      const [ownDesigns, nearDesigns, library] = await Promise.all([
        previewDesigns(
          db,
          ranked.flatMap((x) => (x.from === 'own' ? [x.row] : []))
        ),
        service
          ? previewDesigns(
              service,
              ranked.flatMap((x) => (x.from === 'near' ? [x.row] : []))
            ).catch(() => [])
          : [],
        catalog
          ? catalog
              .hydrate(
                ranked.flatMap((x) => (x.from === 'catalog' ? [x.item] : []))
              )
              .catch(() => [])
          : []
      ])
      const designs = new Map(
        [
          ...ownDesigns,
          ...nearDesigns,
          ...library.flatMap((item): CampaignDesign[] => {
            const html = item.screenshot
              ? originalPreviewHtml(
                  `<main style="max-width:750px;margin:0 auto"><img alt="${escapeHtml(item.title)}" src="${escapeHtml(item.screenshot.url)}" style="display:block;width:100%;height:auto"></main>`
                )
              : item.original?.html
            return html
              ? [
                  {
                    id: item.id,
                    subject: item.title,
                    source: item.from,
                    channel: 'email_design',
                    html,
                    text: item.text
                  }
                ]
              : []
          })
        ].map((design) => [design.id, design])
      )
      return ranked
        .flatMap(({ id }) => designs.get(id) ?? [])
        .filter((design) => design.channel === 'email_design')
        .slice(0, room)
    }
    const exact = await find(
      terms,
      ['subject', 'text_content'],
      holidayShown,
      new Set()
    )
    const others =
      exact.length < holidayEnough
        ? await find(
            fill,
            ['subject'],
            holidayShown - exact.length,
            new Set(exact.map(({ id }) => id))
          )
        : []
    return {
      items: [
        ...exact,
        ...others.map((design) => ({ ...design, otherHoliday: true as const }))
      ],
      error: null
    }
  } catch {
    return {
      items: [],
      error: 'Could not search your campaign library. Try again.'
    }
  }
}
