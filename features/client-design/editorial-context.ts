import 'server-only'
import { z } from 'zod'
import { parse, type DefaultTreeAdapterTypes as T } from 'parse5'
import { SupabaseMemoryStore } from '@/features/agents/supabase-stores'
import type { Store } from '@/features/email-build/ports'
import type { ReferenceCampaign } from '@/features/email-replica/campaign-contract'
import { campaignTable } from '@/features/email-replica/campaign-store'
import {
  ownMessageOf,
  type setupReference
} from '@/features/campaign-workspace/setup-reference'
import { ownLinksIn } from '@/features/letter/own-links'
import { listFindings } from '@/features/onboarding/findings'
import { readKlaviyoHistory } from '@/features/onboarding/history/read'
import { discoverOffers } from '@/features/offers/discovery'
import { linkKey } from '@/features/results/sections'
import { rulesAsData } from '@/features/brand-rules/words'
import { brandWritingContext, campaignSubjectKey } from './copy'
import { measuredCampaignExamples } from './campaign-context'
import type { CampaignCopy, DesignIssue } from './contracts'
import { readEditorialCompetitors } from './editorial-competitors'
import type { EditorialBrief, EditorialPlan } from './editorial-contract'
import { cutoutBrowseId } from './brand-photos'
import type { readClientProductPhotos } from './product-photos'
import type { ClientDesignDb } from './store'
import { visualDigest } from './visual'

type Evidence = EditorialBrief['proof'][number]

export type EditorialSources = {
  campaign: Pick<ReferenceCampaign, 'id' | 'reference_id'>
  setup: ReturnType<typeof setupReference>
  store: Store
  products: Store['products']
  productPhotos: Awaited<ReturnType<typeof readClientProductPhotos>>
  sendAt: string
}

function proofFor(sources: EditorialSources): Evidence[] {
  const proof: Evidence[] = []
  const add = (kind: Evidence['kind'], value: string) => {
    const text = value
      .replace(/[<>{}]/g, '')
      .trim()
      .slice(0, 380)
    if (!text) return
    const id = kind.replaceAll('_', '') + ':' + visualDigest(text).slice(0, 20)
    if (!proof.some((item) => item.id === id)) proof.push({ id, text, kind })
  }
  if (ownMessageOf(sources.setup) === undefined)
    for (const product of sources.products) add('catalog', product.title)
  for (const claim of sources.store.facts.approvedClaims.slice(0, 20))
    add('brand_fact', claim)
  for (const review of (sources.store.confirmed?.reviews ?? []).slice(0, 3))
    add('customer_review', review.quote)
  return proof
}

function landingPages(sources: EditorialSources) {
  const own = ownMessageOf(sources.setup)
  const pages =
    own === undefined
      ? sources.products.map(({ id, title, url }) => ({
          product_id: id as string | null,
          label: title,
          url
        }))
      : ownLinksIn(own)
          .filter((url) => url.startsWith('https:'))
          .map((url) => ({
            product_id: null as string | null,
            label: 'The owner’s own link',
            url
          }))
  const home = sources.store.brand.site
  if (home && linkKey(home))
    pages.push({ product_id: null, label: 'Storefront', url: home })
  return pages
}

const previousDesignSchema = z.object({
  id: z.uuid(),
  state: z.string(),
  original_subject: z.string(),
  original_preview: z.string(),
  saved_angle: z.string(),
  final_edits: z
    .object({
      subject: z.string(),
      preview: z.string(),
      audience: z.string(),
      copy: z
        .array(z.object({ position: z.int(), text: z.string().max(400) }))
        .optional(),
      sections: z.array(z.unknown()).optional(),
      links: z.array(z.unknown()).optional()
    })
    .nullable(),
  remote_campaign: z.string().nullable()
})

async function readPreviousDesigns(
  db: ClientDesignDb,
  tenantId: string,
  campaignId: string
) {
  const fields =
    'id,state,original_subject:draft->>subject,original_preview:draft->>preview,saved_angle:draft->editorial_brief->>angle,final_edits:edits,remote_campaign:checkpoint->delivery->>campaignId'
  const result = await campaignTable(db)
    .select<typeof fields, z.infer<typeof previousDesignSchema>>(fields)
    .eq('tenant_id', tenantId)
    .neq('id', campaignId)
    .in('state', ['ready', 'scheduled'])
    .not('draft->editorial_brief', 'is', null)
    // FLOW-102: flow emails are not campaigns the audience was sent.
    .is('checkpoint->journeyFlow', null)
    .order('updated_at', { ascending: false })
    .limit(24)
  if (result.error) return []
  return (result.data ?? []).flatMap(
    (row) => previousDesignSchema.safeParse(row).data ?? []
  )
}

export function readEditorialFeedback(
  previous: z.infer<typeof previousDesignSchema>[],
  history: Awaited<ReturnType<typeof readKlaviyoHistory>>,
  audienceId: string | undefined,
  now: number
) {
  const measurements = new Map(
    measuredCampaignExamples(history, now).map((entry) => [
      entry.campaign_id,
      entry
    ])
  )
  const examples = previous
    .flatMap((row) => {
      const outcome = row.remote_campaign
        ? measurements.get(row.remote_campaign)
        : undefined
      const edit = row.final_edits
      const subject = edit?.subject ?? row.original_subject
      const preview = edit?.preview ?? row.original_preview
      const changed =
        subject !== row.original_subject ||
        preview !== row.original_preview ||
        !!(edit?.copy?.length || edit?.sections?.length || edit?.links?.length)
      const measurementMatches =
        outcome &&
        outcome.subject === subject &&
        (outcome.preview_text ?? '') === preview
      if (!changed && !measurementMatches) return []
      return [
        {
          campaign_id: row.id,
          angle: row.saved_angle,
          decision: changed ? 'owner_edited' : 'sent_campaign',
          initial_subject: row.original_subject,
          final_subject: subject,
          initial_preview: row.original_preview,
          final_preview: preview,
          body_or_link_edits: !!(
            edit?.copy?.length ||
            edit?.sections?.length ||
            edit?.links?.length
          ),
          saved_copy_edits: (edit?.copy ?? [])
            .slice(0, 3)
            .map(({ text }) => text),
          outcome: measurementMatches
            ? {
                recipients: outcome.recipients,
                revenue_per_recipient: outcome.revenue_per_recipient,
                sent_at: outcome.sent_at
              }
            : null
        }
      ]
    })
    .slice(0, 6)
  const recent = history?.live
    ? history.history.sent
        .filter((item) => {
          const age = now - Date.parse(item.sentAt)
          return item.subject && age >= 0 && age <= 30 * 86400000
        })
        .sort((a, b) => b.sentAt.localeCompare(a.sentAt))
    : []
  const knownAudienceCampaigns = new Set(
    previous.flatMap((row) =>
      audienceId &&
      row.final_edits?.audience === audienceId &&
      row.remote_campaign
        ? [row.remote_campaign]
        : []
    )
  )
  const audienceRecent = recent.filter(
    (row) => row.campaignId && knownAudienceCampaigns.has(row.campaignId)
  )
  const recentCampaigns = audienceRecent.length ? audienceRecent : recent
  const seen = new Set<string>()
  return {
    owner_edits_and_outcomes: examples,
    recent_scope: audienceRecent.length
      ? 'confirmed_gros_audience'
      : 'workspace',
    recent_campaigns: recentCampaigns.flatMap((row) => {
      const id = row.campaignId ?? row.id
      if (seen.has(id) || seen.size >= 3) return []
      seen.add(id)
      return [
        {
          subject: row.subject,
          sent_at: row.sentAt,
          offers_mentioned: discoverOffers(
            [row.subject, row.preview].filter(Boolean).join(' '),
            history?.history.currency
          )
            .map(({ label }) => label)
            .slice(0, 2)
        }
      ]
    })
  }
}

export async function readEditorialContext(
  db: ClientDesignDb,
  tenantId: string,
  sources: EditorialSources,
  options: { includeBackground?: boolean; includeCompetitors?: boolean } = {}
) {
  const now = Date.now()
  const industry = sources.store.industry
  const memory = new SupabaseMemoryStore(db)
  const [competitors, lessons, findings, recent] = await Promise.all([
    options.includeCompetitors === false
      ? null
      : readEditorialCompetitors(
          db,
          tenantId,
          { industry, referenceId: sources.campaign.reference_id },
          now
        ).catch(() => null),
    options.includeBackground
      ? Promise.all(
          ['brief-writer', 'copywriter', 'art-director'].map((agent) =>
            memory.rulesFor({
              tenantId,
              industry,
              agent,
              now: new Date(now).toISOString()
            })
          )
        ).catch(() => [])
      : [],
    options.includeBackground
      ? listFindings(db, tenantId, {
          topic: 'review_theme',
          minConfidence: 0.7
        }).catch(() => [])
      : [],
    options.includeBackground
      ? Promise.all([
          readPreviousDesigns(db, tenantId, sources.campaign.id),
          readKlaviyoHistory(db, tenantId).catch(() => null)
        ])
          .then(([previous, history]) =>
            readEditorialFeedback(
              previous,
              history,
              sources.setup?.audience.id,
              now
            )
          )
          .catch(() => null)
      : null
  ])
  return {
    audience: sources.setup?.audience.label ?? null,
    owner_goal: sources.setup?.goal ?? null,
    owner_brief: sources.setup?.brief ?? null,
    send_at: sources.sendAt,
    proof: proofFor(sources),
    destinations: landingPages(sources),
    competitor_evidence: competitors,
    brand_voice: options.includeBackground
      ? brandWritingContext(sources.store)
      : null,
    customer_themes: [
      ...new Set(
        findings
          .filter((finding) => finding.pass !== 'sample')
          .map(({ statement }) => statement)
      )
    ].slice(0, 8),
    owner_rules: rulesAsData(sources.store.ownerRules ?? []),
    lessons: [
      ...new Map(lessons.flat().map((rule) => [rule.id, rule])).values()
    ]
      // The owner's own rules are given above, whole.
      .filter((rule) => rule.source !== 'owner_rule')
      .slice(0, 10)
      .map(({ kind, rule, source, evidenceCount, tenantId: ruleTenant }) => ({
        kind,
        rule,
        source,
        evidence_count: evidenceCount,
        scope: ruleTenant ? 'this_brand' : 'shared_guidance'
      })),
    feedback: recent
  }
}

type EditorialContext = Awaited<ReturnType<typeof readEditorialContext>>

export function verifyEditorialPlan(
  plan: EditorialPlan,
  copy: CampaignCopy,
  context: EditorialContext,
  sources: EditorialSources,
  playbookVersion: string
): { issues: DesignIssue[]; brief: EditorialBrief | null } {
  const issues: DesignIssue[] = []
  const add = (where: string, found: string, allowed: string) =>
    issues.push({ check: 'brief', where, found, allowed, message: allowed })
  const lead = sources.products.find(({ id }) => id === copy.lead_product_id)
  if (!lead)
    add(
      'editorial_plan',
      copy.lead_product_id,
      'Choose a lead product selected for this draft.'
    )
  const cta = linkKey(plan.cta.url)
  if (
    !cta ||
    !context.destinations.some(
      ({ url, product_id }) =>
        linkKey(url) === cta &&
        (product_id === null || product_id === copy.lead_product_id)
    )
  )
    add(
      'editorial_plan.cta',
      plan.cta.url,
      'Use the selected lead product URL or the verified storefront URL.'
    )
  const proof = [...new Set(plan.proof_ids)].flatMap((id) => {
    const match = context.proof.find((item) => item.id === id)
    if (!match)
      add(
        'editorial_plan.proof_ids',
        id,
        'Use proof IDs supplied for this campaign.'
      )
    return match ?? []
  })
  const patterns = [...new Set(plan.reference_patterns)].flatMap((id) => {
    const match = context.competitor_evidence?.patterns.find(
      (item) => item.id === id
    )
    if (!match) {
      add(
        'editorial_plan.reference_patterns',
        id,
        'Use a pattern supplied for this campaign or leave the list empty.'
      )
      return []
    }
    return [
      { id, label: match.label, brands: match.brands, emails: match.emails }
    ]
  })
  const photoIds = new Set(
    sources.productPhotos.flatMap(({ product_id, photos, cutout }) => [
      ...photos.map(({ id }) => id),
      ...(cutout ? [cutoutBrowseId(product_id, cutout.id)] : [])
    ])
  )
  for (const section of plan.visual_plan)
    if (section.photo_id && !photoIds.has(section.photo_id))
      add(
        'editorial_plan.visual_plan',
        section.photo_id,
        'Use a product photo option ID from this job or describe the brand artwork in purpose.'
      )
  if (plan.visual_plan[0]?.role !== 'hero')
    add(
      'editorial_plan.visual_plan',
      plan.visual_plan[0]?.role ?? '',
      'Begin the visual plan with the hero.'
    )
  if (issues.length || !lead) return { issues, brief: null }
  return {
    issues: [],
    brief: {
      ...plan,
      version: 1,
      audience:
        context.audience
          ?.replace(/[<>{}]/g, '')
          .trim()
          .slice(0, 200) || null,
      angle: copy.angle,
      lead_product_id: lead.id,
      lead_product_title:
        (ownMessageOf(sources.setup) === undefined ? lead.title : 'No product')
          .replace(/[<>{}]/g, '')
          .trim()
          .slice(0, 250) || 'Selected product',
      offer_code: copy.offer_code ?? null,
      proof,
      patterns,
      playbook_version: playbookVersion
    }
  }
}

export function checkEditorialCta(
  brief: EditorialBrief,
  html: string
): DesignIssue[] {
  const target = linkKey(brief.cta.url)
  const label = campaignSubjectKey(brief.cta.label)
  const matches = (node: T.Node): boolean => {
    if ('tagName' in node && node.tagName === 'a') {
      const href = node.attrs.find(({ name }) => name === 'href')?.value ?? ''
      if (
        linkKey(href) === target &&
        campaignSubjectKey(anchorWords(node)) === label
      )
        return true
    }
    return 'childNodes' in node && node.childNodes.some(matches)
  }
  if (matches(parse(html))) return []
  return [
    {
      check: 'brief',
      where: 'full_html',
      found: brief.cta.label + ' → ' + brief.cta.url,
      allowed:
        'Include the reviewed primary CTA label and destination in the HTML.',
      message: 'The primary CTA differs from the saved campaign brief.'
    }
  ]
}

function anchorWords(node: T.Node): string {
  if (node.nodeName === '#text' && 'value' in node) return node.value
  if ('tagName' in node && node.tagName === 'img')
    return node.attrs.find(({ name }) => name === 'alt')?.value ?? ''
  return 'childNodes' in node ? node.childNodes.map(anchorWords).join(' ') : ''
}
