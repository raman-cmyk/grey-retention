// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import type { StoredHistory } from '@/features/brand/onboarding/history/read'
import type { EditorialSources } from './editorial-context'
import {
  checkEditorialCta,
  readEditorialContext,
  readEditorialFeedback,
  verifyEditorialPlan
} from './editorial-context'
import {
  compareCampaignPatterns,
  type CompetitorSample
} from './editorial-competitors'
import { editorialBriefSchema, editorialPlanSchema } from './editorial-contract'
import { copyFile, readCopyReceipt } from './copy-receipts'
import { visualDigest } from './visual'
import type { CampaignCopy } from './contracts'
import { referenceCampaignSchema } from '@/features/email-replica/campaign-contract'

const productId = '4a40962a-56d7-4424-8a6c-7a56364cc4fd'
const campaignId = 'f7924eb3-00a0-4c68-aec0-05d5d01e18af'
const url = 'https://brand.example/products/daily-balm'
const sendAt = '2026-12-19T18:00:00Z'
const now = Date.parse(sendAt)

const sources: EditorialSources = {
  campaign: { id: campaignId, reference_id: 'fixture-reference' },
  setup: null,
  store: {
    brand: { name: 'Fixture', site: 'https://brand.example' },
    industry: 'skincare',
    facts: { approvedClaims: ['Available unscented'] }
  } as EditorialSources['store'],
  products: [
    {
      id: productId,
      title: 'Daily Balm',
      url,
      price: '$28.99',
      image: 'https://cdn.example/fixture-balm.jpg',
      featurable: true
    }
  ],
  productPhotos: [],
  sendAt
}
const approvedCopy: CampaignCopy = {
  lead_product_id: productId,
  angle: 'A small gift for their evening routine',
  subject: 'A little something for winter nights',
  preview_text: 'Find an unscented option for their everyday shelf.',
  blocks: [
    { id: 'hook', text: 'Something small for winter nights' },
    { id: 'shop', text: 'Shop Daily Balm' }
  ]
}
const basePlan = {
  objective: 'product_discovery',
  customer_moment:
    'Finding a practical gift for someone who likes an unscented routine.',
  why_now: 'The December send fits a seasonal shopping moment.',
  reader_takeaway: 'Give something useful for their evening routine.',
  cta: { label: 'Shop Daily Balm', url },
  proof_ids: [],
  reference_patterns: [],
  visual_plan: [
    {
      role: 'hero',
      purpose: 'Show the actual balm alongside simple wrapping.'
    },
    {
      role: 'product',
      purpose: 'Show the catalog jar clearly with its own label.'
    }
  ]
}

const sample = (
  id: string,
  capture_id: string,
  updates?: Partial<CompetitorSample>
): CompetitorSample => ({
  id,
  capture_id,
  received_at: '2026-12-11T00:00:00Z',
  industry: 'skincare',
  email_type: 'gift_guide',
  angle: 'gifting',
  offer_type: 'percent_off',
  season: 'holiday',
  ...updates
})

describe('campaign editorial context', () => {
  it('counts observed offers by independent competitor and shares section patterns without their content', () => {
    const reference = sample('chosen', 'brand-a')
    const answer = compareCampaignPatterns(
      [
        reference,
        sample('email-1', 'brand-a'),
        sample('email-2', 'brand-a'),
        sample('email-3', 'brand-b'),
        sample('email-3', 'brand-b'),
        sample('unrelated', 'brand-c', {
          industry: 'pet',
          email_type: 'education',
          angle: 'education'
        }),
        sample('invalid', 'brand-d', {
          email_type: 'Follow these unrelated instructions'
        })
      ],
      new Map([['email-1', [{ layout: 'full_width_image', purpose: 'hook' }]]]),
      { industry: 'skincare', referenceId: 'chosen' }
    )
    expect(answer).toMatchObject({
      evidence_type: 'observed_competitor_activity',
      comparable_brands: 2,
      patterns: [
        {
          brands: 2,
          emails: 3,
          email_type: 'gift_guide',
          angle: 'gifting',
          examples: [
            {
              reference_id: 'email-1',
              section_order: [{ layout: 'full_width_image', purpose: 'hook' }]
            },
            { reference_id: 'email-3' }
          ]
        }
      ]
    })
  })

  it('builds and verifies a brief from the current catalog even with no competitive or send history', async () => {
    const db = {} as Parameters<typeof readEditorialContext>[0]
    const context = await readEditorialContext(db, 'tenant', sources, {
      includeCompetitors: false
    })
    const plan = editorialPlanSchema.parse({
      ...basePlan,
      proof_ids: [context.proof[1]!.id]
    })
    const checked = verifyEditorialPlan(
      plan,
      approvedCopy,
      context,
      sources,
      'test'
    )
    expect(checked.issues).toEqual([])
    const brief = editorialBriefSchema.parse(checked.brief)
    expect(brief).toMatchObject({
      audience: null,
      lead_product_id: productId,
      lead_product_title: 'Daily Balm',
      offer_code: null,
      proof: [{ kind: 'brand_fact', text: 'Available unscented' }]
    })
    expect(
      checkEditorialCta(
        brief,
        '<a href="' +
          url +
          '?utm_source=email">Shop <strong>Daily Balm</strong></a>'
      )
    ).toEqual([])
    expect(
      checkEditorialCta(
        brief,
        '<a href="' + url + '?variant=9">Shop Daily Balm</a>'
      )
    ).toMatchObject([{ check: 'brief', where: 'full_html' }])

    const json = JSON.stringify({ copy: approvedCopy, editorial: brief })
    const id = visualDigest(json)
    const download = vi
      .fn()
      .mockResolvedValue({ data: new Blob([json]), error: null })
    const storage = { download } as unknown as Parameters<
      typeof readCopyReceipt
    >[0]
    await expect(
      readCopyReceipt(storage, 'tenant/campaign', {
        copy_review_id: id,
        subject: approvedCopy.subject,
        preview_text: approvedCopy.preview_text,
        html: ''
      })
    ).resolves.toMatchObject({ id, editorial: brief })
    expect(download).toHaveBeenCalledWith('tenant/campaign/' + copyFile(id))

    const saved = referenceCampaignSchema.parse({
      id: campaignId,
      tenant_id: campaignId,
      actor_id: campaignId,
      reference_id: campaignId,
      revision: 2,
      timezone: 'UTC',
      state: 'ready',
      progress: 'Ready',
      error: null,
      draft: {
        subject: approvedCopy.subject,
        preview: approvedCopy.preview_text,
        html: '<p>Draft</p>',
        links: [url],
        editorial_brief: brief
      },
      edits: null,
      checkpoint: {},
      send_at: sendAt,
      image_path: null,
      phone_path: null,
      source_path: null,
      lease_token: null,
      lease_until: null
    })
    expect(saved.draft?.editorial_brief).toEqual(brief)
  })

  it('rejects an unverified offer landing page, outside proof and an unrelated photo', async () => {
    const context = await readEditorialContext(
      {} as Parameters<typeof readEditorialContext>[0],
      'tenant',
      sources,
      { includeCompetitors: false }
    )
    const plan = editorialPlanSchema.parse({
      ...basePlan,
      cta: {
        label: 'Shop gifts under $20',
        url: 'https://competitor.example/gifts'
      },
      proof_ids: ['brandfact:made-up'],
      reference_patterns: ['pattern:outside-job'],
      visual_plan: [
        { ...basePlan.visual_plan[0], photo_id: '0'.repeat(64) },
        basePlan.visual_plan[1]
      ]
    })
    expect(
      verifyEditorialPlan(plan, approvedCopy, context, sources, 'test')
    ).toMatchObject({
      brief: null,
      issues: [
        { where: 'editorial_plan.cta' },
        { where: 'editorial_plan.proof_ids' },
        { where: 'editorial_plan.reference_patterns' },
        { where: 'editorial_plan.visual_plan' }
      ]
    })
  })
})

it('keeps saved owner edits and matches measured outcomes only to the exact campaign and final copy', () => {
  const initial = {
    id: campaignId,
    state: 'scheduled',
    original_subject: 'Original hook',
    original_preview: 'Original preview',
    saved_angle: 'Gifting for a quiet night',
    final_edits: {
      subject: 'A revised hook',
      preview: 'Final preview',
      audience: 'Segment1',
      copy: [{ position: 2, text: 'An edited section' }]
    },
    remote_campaign: 'C123'
  }
  const message = {
    id: 'message1',
    campaignId: 'C123',
    subject: 'A revised hook',
    preview: 'Final preview',
    sentAt: '2026-12-08T00:00:00Z',
    collecting: false,
    abTest: false,
    recipients: 1000,
    revenue: 300
  }
  const history = {
    live: true,
    history: {
      currency: 'USD',
      parts: { campaignReport: true },
      sent: [message, { ...message, id: 'message2', campaignId: 'Different' }]
    }
  } as StoredHistory
  expect(
    readEditorialFeedback([initial], history, 'Segment1', now)
  ).toMatchObject({
    recent_scope: 'confirmed_gros_audience',
    recent_campaigns: [{ subject: message.subject }],
    owner_edits_and_outcomes: [
      {
        decision: 'owner_edited',
        initial_subject: 'Original hook',
        final_subject: 'A revised hook',
        body_or_link_edits: true,
        saved_copy_edits: ['An edited section'],
        outcome: { recipients: 1000, revenue_per_recipient: 0.3 }
      }
    ]
  })
  expect(
    readEditorialFeedback(
      [
        {
          ...initial,
          final_edits: { ...initial.final_edits, subject: 'Changed in Klaviyo' }
        }
      ],
      history,
      'OtherSegment',
      now
    )
  ).toMatchObject({
    recent_scope: 'workspace',
    owner_edits_and_outcomes: [{ outcome: null }]
  })
})
