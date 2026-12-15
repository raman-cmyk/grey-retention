// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ read: vi.fn(), edited: vi.fn() }))
vi.mock('./drafts', () => ({ readDraft: m.read }))
vi.mock('@/features/klaviyo-push/shown', async () => ({
  ...(await vi.importActual('@/features/klaviyo-push/shown')),
  designEdited: m.edited
}))
import { assertUnchangedDraft } from './unchanged-draft'
import { fingerprints } from '@/features/klaviyo-push/fingerprints'
import type { KlaviyoClient } from './client'
const client = {} as KlaviyoClient,
  variation = {
    id: 'V01',
    subject: 'Collection',
    preview: 'New collection',
    templateId: 'T01'
  },
  proof = {
    written: fingerprints([variation]),
    shown: 'V01:T01:hash',
    ab: null as string | null
  }
beforeEach(() => {
  vi.clearAllMocks()
  m.read.mockResolvedValue({
    campaignId: 'C01',
    status: 'draft',
    winnerPercentage: null,
    variations: [variation]
  })
  m.edited.mockResolvedValue(false)
})
describe('unchanged provider draft proof', () => {
  it('accepts one unchanged recorded draft', async () => {
    await expect(
      assertUnchangedDraft(client, 'C01', 'M01', proof)
    ).resolves.toMatchObject({ status: 'draft' })
  })
  it('does not lose an added variation with duplicate subject fingerprints', async () => {
    m.read.mockResolvedValue({
      campaignId: 'C01',
      status: 'draft',
      winnerPercentage: 0,
      variations: [
        variation,
        { ...variation, id: 'V02', templateId: 'ExternalTemplate' }
      ]
    })
    await expect(
      assertUnchangedDraft(client, 'C01', 'M01', proof)
    ).rejects.toThrow('changed')
  })
  it('requires a verified even test with no automatic winner', async () => {
    const other = { ...variation, id: 'V02', subject: 'Other subject' },
      both = {
        written: fingerprints([variation, other]),
        shown: 'V01:T01:hash,V02:T01:hash',
        ab: 'verified'
      }
    for (const winnerPercentage of [20, 100, null]) {
      m.read.mockResolvedValue({
        campaignId: 'C01',
        status: 'draft',
        winnerPercentage,
        variations: [variation, other]
      })
      await expect(
        assertUnchangedDraft(client, 'C01', 'M01', both)
      ).rejects.toThrow('test settings')
    }
    m.read.mockResolvedValue({
      campaignId: 'C01',
      status: 'draft',
      winnerPercentage: 0,
      variations: [variation, other]
    })
    await expect(
      assertUnchangedDraft(client, 'C01', 'M01', both)
    ).resolves.toBeTruthy()
  })
  it('refuses an unknown template comparison', async () => {
    m.edited.mockResolvedValue(null)
    await expect(
      assertUnchangedDraft(client, 'C01', 'M01', proof)
    ).rejects.toThrow('changed')
  })
  it('refuses missing recorded variations and non-draft status', async () => {
    for (const status of ['scheduled', 'sending', 'sent']) {
      m.read.mockResolvedValue({
        campaignId: 'C01',
        status,
        variations: [variation]
      })
      await expect(
        assertUnchangedDraft(client, 'C01', 'M01', proof)
      ).rejects.toThrow('changed')
    }
    m.read.mockResolvedValue({
      campaignId: 'C01',
      status: 'draft',
      variations: []
    })
    await expect(
      assertUnchangedDraft(client, 'C01', 'M01', proof)
    ).rejects.toThrow('changed')
  })
})
