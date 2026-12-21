import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import type { CatalogEntry } from '@/features/brand/onboarding/catalog/read'
import type { StoredHistory } from '@/features/brand/onboarding/history/read'
import type { EmailResult } from '@/features/klaviyo/results/read'
import {
  measuredCampaignAngles,
  measuredCampaignExamples,
  rankedCampaignProducts
} from './campaign-context'

const now = Date.parse('2026-12-18T00:00:00Z')
const sentAt = '2026-12-07T00:00:00Z'

describe('Claude campaign evidence', () => {
  it('ranks only available products by real sales and preserves the job selections', () => {
    const product = (id: string, unitsSold90d: number) =>
      ({
        id,
        title: id,
        url: 'https://brand.example/products/' + id,
        unitsSold90d,
        unitsSold30d: 0,
        bestsellerRank: null
      }) as CatalogEntry
    expect(
      rankedCampaignProducts(
        [
          product('selected', 5),
          product('bestseller', 50),
          product('retired', 500),
          product('no-sales', 0)
        ],
        new Set(['selected', 'bestseller', 'no-sales']),
        new Set(['selected'])
      )
    ).toMatchObject([
      {
        product_id: 'bestseller',
        rank: 1,
        units_sold_90d: 50,
        selected_for_job: false
      },
      {
        product_id: 'selected',
        rank: 2,
        units_sold_90d: 5,
        selected_for_job: true
      }
    ])
  })

  it('separates real campaign results from incomplete reports and A/B variants', () => {
    const message = {
      id: 'message1',
      campaignId: 'campaign1',
      subject: 'A campaign',
      preview: '',
      sentAt,
      collecting: false,
      abTest: false,
      recipients: 1000,
      revenue: 200
    }
    const history = {
      live: true,
      history: {
        parts: { campaignReport: true },
        sent: [
          message,
          { ...message, id: 'split1', campaignId: 'split', revenue: 999 },
          { ...message, id: 'split2', campaignId: 'split', revenue: 999 },
          { ...message, id: 'early', campaignId: 'early', collecting: true }
        ]
      }
    } as StoredHistory
    expect(measuredCampaignExamples(history, now)).toMatchObject([
      { campaign_id: 'campaign1', revenue_per_recipient: 0.2 }
    ])
    history.history.parts.campaignReport = false
    expect(measuredCampaignExamples(history, now)).toEqual([])
  })

  it('ranks repeated unedited angles with weighted results and ignores drafts, duplicates and rewrites', () => {
    const result = (
      campaignId: string,
      angle: string,
      people: number,
      revenue: number
    ): EmailResult => ({
      buildId: campaignId,
      runId: 'run',
      slot: 0,
      sample: false,
      campaignId,
      planned: { angle },
      status: 'sent',
      changed: false,
      designChanged: false,
      designEvidence: false,
      scheduledFor: null,
      sendStrategy: 'static',
      sentAt,
      pulls: 3,
      final: true,
      complete: true,
      checkedAt: sentAt,
      paused: null,
      clicks: [],
      results: [
        {
          variation: null,
          name: null,
          design: null,
          statistics: { recipients: people, conversion_value: revenue }
        }
      ]
    })
    const one = result('a', 'Winter gifts', 100, 50)
    const two = result('b', 'Winter gifts', 300, 30)
    const three = result('c', 'Winter gifts', 600, 20)
    expect(
      measuredCampaignAngles(
        [
          one,
          two,
          three,
          one,
          result('single', 'New arrivals', 100, 200),
          { ...result('draft', 'Draft', 100, 500), status: 'draft' },
          { ...result('edited', 'Edited', 100, 500), changed: true },
          result('tiny', 'Small audience', 5, 200)
        ],
        now
      )
    ).toMatchObject([
      {
        angle: 'Winter gifts',
        sends: 3,
        repeated: true,
        revenue_per_recipient: 0.1
      },
      {
        angle: 'New arrivals',
        sends: 1,
        repeated: false,
        revenue_per_recipient: 2
      }
    ])
  })
})
