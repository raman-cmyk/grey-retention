import 'server-only'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { observerAllowed } from '@/features/competitors/inbox/observer-access'
import { readCompetitorSuggestions } from '@/features/brand/onboarding/suggested-competitors'
import {
  angles,
  emailTypes,
  industries,
  layouts,
  offerTypes,
  purposes,
  seasons
} from '@/features/competitors/intelligence/taxonomy'
import type { ClientDesignDb } from './store'

const tags = z.object({
  industry: z.enum(industries).nullable().catch(null),
  email_type: z.enum(emailTypes).nullable().catch(null),
  angle: z.enum(angles).nullable().catch(null),
  offer_type: z.enum(offerTypes).nullable().catch(null),
  season: z.enum(seasons).nullable().catch(null)
})

export type CompetitorSample = {
  id: string
  capture_id: string
  received_at: string
  industry: string | null
  email_type: string | null
  angle: string | null
  offer_type: string | null
  season: string | null
}

type SectionSignal = {
  layout: string
  purpose: string
}

export function compareCampaignPatterns(
  rows: readonly CompetitorSample[],
  sections: ReadonlyMap<string, SectionSignal[]>,
  input: { industry: string; referenceId: string }
) {
  const primary = rows.find((row) => row.id === input.referenceId)
  const reference = tags.safeParse(primary).data
  const seen = new Set<string>()
  const eligible = rows.flatMap((row) => {
    if (seen.has(row.id) || row.id === input.referenceId) return []
    seen.add(row.id)
    const label = tags.parse(row)
    if (!label.email_type || !label.angle) return []
    const sameIndustry = label.industry === input.industry
    const sameType = label.email_type === reference?.email_type
    const sameSeason = !!label.season && label.season === reference?.season
    const sameAngle = label.angle === reference?.angle
    if (!sameIndustry && !sameType && !sameAngle) return []
    return [
      {
        row,
        label,
        score:
          Number(sameIndustry) * 3 +
          Number(sameType) * 4 +
          Number(sameSeason) * 2 +
          Number(sameAngle) * 2
      }
    ]
  })
  const groups = new Map<string, typeof eligible>()
  for (const entry of eligible) {
    const key = [
      entry.label.email_type,
      entry.label.angle,
      entry.label.season
    ].join('|')
    const group = groups.get(key) ?? []
    group.push(entry)
    groups.set(key, group)
  }
  const brands = new Set(eligible.map(({ row }) => row.capture_id)).size
  const patterns = [...groups.entries()].map(([key, group]) => {
    const ordered = group.sort(
      (a, b) =>
        b.score - a.score || b.row.received_at.localeCompare(a.row.received_at)
    )
    const exampleBrands = new Set<string>()
    const examples = ordered.flatMap(({ row, label }) => {
      if (exampleBrands.size >= 3 || exampleBrands.has(row.capture_id))
        return []
      exampleBrands.add(row.capture_id)
      return [
        {
          reference_id: row.id,
          observed_on: row.received_at.slice(0, 10),
          offer_type: label.offer_type,
          section_order: sections.get(row.id) ?? []
        }
      ]
    })
    const { label, score } = ordered[0]!
    return {
      id:
        'pattern:' +
        createHash('sha256').update(key).digest('hex').slice(0, 20),
      label: [label.email_type, label.angle, label.season]
        .filter(Boolean)
        .join(' / ')
        .replaceAll('_', ' '),
      email_type: label.email_type,
      angle: label.angle,
      season: label.season,
      brands: new Set(group.map(({ row }) => row.capture_id)).size,
      emails: group.length,
      score,
      examples
    }
  })
  return {
    evidence_type: 'observed_competitor_activity',
    looked_back_days: 90,
    comparable_brands: brands,
    patterns: patterns
      .sort(
        (a, b) =>
          b.score - a.score || b.brands - a.brands || b.emails - a.emails
      )
      .slice(0, 4)
      .map(({ score, ...pattern }) => ({ ...pattern, relevance: score }))
  }
}

export async function readEditorialCompetitors(
  db: ClientDesignDb,
  tenantId: string,
  input: { industry: string; referenceId: string },
  now: number
) {
  const [following, hidden, niche] = await Promise.all([
    db
      .from('competitor_subscriptions')
      .select('capture_id')
      .eq('tenant_id', tenantId)
      .eq('active', true)
      .limit(50),
    db.from('competitor_hidden').select('capture_id').eq('tenant_id', tenantId),
    readCompetitorSuggestions(db, tenantId, {
      service: db,
      now: new Date(now)
    }).catch(() => [])
  ])
  if (following.error || hidden.error)
    throw new Error('Competitor evidence is unavailable.')
  const excluded = new Set(hidden.data.map(({ capture_id }) => capture_id))
  const ids = [
    ...new Set([
      ...following.data.map(({ capture_id }) => capture_id),
      ...niche.map(({ captureId }) => captureId)
    ])
  ].filter((id) => !excluded.has(id))
  if (!ids.length) return compareCampaignPatterns([], new Map(), input)
  const found = await db
    .from('competitor_emails')
    .select(
      'id,capture_id,received_at,industry,email_type,angle,offer_type,season,external_id,inbox_message_id,synthetic'
    )
    .in('capture_id', ids)
    .eq('synthetic', false)
    .is('removed_at', null)
    .gte('received_at', new Date(now - 90 * 86400000).toISOString())
    .lte('received_at', new Date(now).toISOString())
    .order('received_at', { ascending: false })
    .limit(360)
  if (found.error) throw new Error('Competitor evidence is unavailable.')
  // Recheck the same curation, tenant follow and hide rules as the library.
  const allowed = await observerAllowed(found.data)
  const shortlist = compareCampaignPatterns(allowed, new Map(), input)
  const relevant = new Set(
    shortlist.patterns.flatMap((pattern) =>
      pattern.examples.map(({ reference_id }) => reference_id)
    )
  )
  const inbox = new Map(
    allowed.flatMap((row) =>
      row.inbox_message_id && relevant.has(row.id)
        ? [[row.inbox_message_id, row.id] as const]
        : []
    )
  )
  if (!inbox.size) return shortlist
  const blocks = await db
    .from('email_sections')
    .select('inbox_message_id,layout,purpose,ordinal')
    .in('inbox_message_id', [...inbox.keys()])
    .order('ordinal')
    .limit(200)
  if (blocks.error) return shortlist
  const sectionTags = z.object({
    layout: z.enum(layouts),
    purpose: z.enum(purposes)
  })
  const sections = new Map<string, SectionSignal[]>()
  for (const block of blocks.data) {
    const id = inbox.get(block.inbox_message_id)
    const parsed = sectionTags.safeParse(block)
    if (!id || !parsed.success) continue
    const list = sections.get(id) ?? []
    if (list.length < 8) list.push(parsed.data)
    sections.set(id, list)
  }
  return compareCampaignPatterns(allowed, sections, input)
}
