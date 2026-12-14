'use server'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { observerAllowed } from '@/features/inbox/observer-access'
import { observerEnabled } from '@/features/inbox/observer-sheet'
import { originalPreviews } from '@/features/inbox/original-previews'
import { originalPreviewHtml } from '@/features/inbox/original-preview-html'
import { isSampleDomain } from '@/features/library/inspirations/domain'
import { emailFormat } from '@/features/library/reference-library/model'
import { readCompetitorSuggestions } from '@/features/onboarding/suggested-competitors'
import { maxAgeDays } from '@/features/studio/reference'
import { emailTypeOf, findPlaybook, touchpointsOf } from './playbooks'
import {
  designScore,
  type SequenceDesign,
  type SequenceDesignResult
} from './sequence-design-match'
import { readStoreKind } from './store-kind'

/** Library emails read per sequence before ranking. */
const readLimit = 400
/** Ranked designs whose markup is loaded and returned. */
const returned = 24
/** Seasonal emails come once a year, so a year and a bit of them is read. */
const seasonalDays = 400

/**
 * DESIGN-PICK for a sequence: designed emails, from the brands the store
 * follows and the brands of its niche (Inspiration's "Your niche": its own
 * kind and industry, never one it hid), whose labels suit the sequence. For
 * Black Friday that is Black Friday emails only. The workspace's own client
 * reads the follows and hides; the niche brands' emails are read with the
 * server's client exactly as Your niche reads them, and only the ranked
 * designs' previews leave the server. Real brands' emails pass the same
 * Observer check as everywhere else; a sample brand's are sample content.
 */
export async function sequenceDesigns(
  input: unknown
): Promise<SequenceDesignResult> {
  const context = await requireRequestContext('client')
  const id = z.string().trim().max(80).safeParse(input)
  const playbook = id.success ? findPlaybook(id.data) : undefined
  if (!playbook) return { items: [], error: 'This sequence is not available.' }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { items: [], error: 'Sign in to see your library designs.' }
  const service = createServiceClient()
  try {
    const [subscriptions, hidden, suggestions, kind] = await Promise.all([
      db
        .from('competitor_subscriptions')
        .select('capture_id')
        .eq('tenant_id', context.tenantId)
        .eq('active', true)
        .limit(50),
      db
        .from('competitor_hidden')
        .select('capture_id')
        .eq('tenant_id', context.tenantId),
      service
        ? readCompetitorSuggestions(db, context.tenantId, { service }).catch(
            () => []
          )
        : Promise.resolve([]),
      readStoreKind(db, context.tenantId)
    ])
    if (subscriptions.error || hidden.error) throw Error('Library unavailable')
    const excluded = new Set(hidden.data.map((h) => h.capture_id))
    const followed = new Set(
      subscriptions.data
        .map((s) => s.capture_id)
        .filter((c) => !excluded.has(c))
    )
    const niche = new Map(
      suggestions
        .filter(
          (s) =>
            !excluded.has(s.captureId) &&
            !followed.has(s.captureId) &&
            (isSampleDomain(s.domain) || observerEnabled())
        )
        .map((s) => [s.captureId, s] as const)
    )
    const captures = [...followed, ...niche.keys()]
    if (!captures.length) return { items: [], error: null }
    // Niche brands are not readable by the workspace itself.
    const reader = niche.size && service ? service : db
    const seasons = playbook.match.seasons ?? []
    const labels = seasons.length
      ? `season.in.(${seasons.join(',')})`
      : `email_type.in.(${[
          ...new Set([
            ...playbook.match.types,
            ...touchpointsOf(playbook, kind.style).map((tp) =>
              emailTypeOf(tp, playbook)
            )
          ])
        ].join(',')})`
    const days = seasons.length ? seasonalDays : maxAgeDays
    const result = await reader
      .from('competitor_emails')
      .select(
        'id,capture_id,external_id,subject,text_content,inbox_message_id,synthetic,format_override,industry,email_type,offer_type,season'
      )
      .in('capture_id', captures)
      .eq('labels_state', 'tagged')
      .or(labels)
      .not('inbox_message_id', 'is', null)
      .is('removed_at', null)
      .gte('received_at', new Date(Date.now() - days * 86400000).toISOString())
      .order('received_at', { ascending: false })
      .order('id')
      .limit(readLimit)
    if (result.error) throw result.error
    // A followed brand's sample emails never show for a real store, and a
    // niche brand's emails are of its own kind (sample or real).
    const rows = (await observerAllowed(result.data)).filter((row) =>
      followed.has(row.capture_id)
        ? !row.synthetic
        : row.synthetic ===
          isSampleDomain(niche.get(row.capture_id)?.domain ?? '')
    )
    const best = (row: (typeof rows)[number]) =>
      Math.max(
        0,
        ...[
          ...new Set(
            touchpointsOf(playbook, kind.style).map((tp) =>
              emailTypeOf(tp, playbook)
            )
          )
        ].map((type) =>
          designScore(
            {
              id: row.id,
              subject: '',
              brand: '',
              followed: followed.has(row.capture_id),
              industry: row.industry,
              emailType: row.email_type,
              season: row.season,
              offerType: row.offer_type,
              html: null
            },
            playbook,
            type,
            kind.industry
          )
        )
      )
    const ranked = rows
      .map((row, order) => ({ row, order, score: best(row) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.order - b.order)
      .slice(0, returned * 2)
      .map((x) => x.row)
    if (!ranked.length) return { items: [], error: null }
    const [brands, markup, originals] = await Promise.all([
      reader
        .from('competitor_captures')
        .select('id,brand_name,domain')
        .in('id', [...new Set(ranked.map((r) => r.capture_id))]),
      reader
        .from('competitor_emails')
        .select('id,safe_html')
        .in(
          'id',
          ranked.map((r) => r.id)
        )
        .is('removed_at', null),
      originalPreviews(ranked)
    ])
    if (brands.error || markup.error) throw Error('Library unavailable')
    const items: SequenceDesign[] = []
    for (const row of ranked) {
      const safe_html = markup.data.find((m) => m.id === row.id)?.safe_html
      if (safe_html === undefined) continue
      const original = originals.get(row.inbox_message_id ?? '')
      // Only designed emails: a text email is not a design to follow.
      if (
        emailFormat({
          ...row,
          safe_html,
          original_format: original?.format
        }) === 'text'
      )
        continue
      const brand = brands.data.find((b) => b.id === row.capture_id)
      items.push({
        id: row.id,
        subject: row.subject || 'Untitled email',
        brand: brand?.brand_name || brand?.domain || 'Your library',
        followed: followed.has(row.capture_id),
        industry: row.industry,
        emailType: row.email_type,
        season: row.season,
        offerType: row.offer_type,
        html: originalPreviewHtml(original?.html ?? safe_html ?? '')
      })
      if (items.length >= returned) break
    }
    return { items, error: null }
  } catch {
    return {
      items: [],
      error: 'Could not read your library designs. GROS will pick them.'
    }
  }
}
