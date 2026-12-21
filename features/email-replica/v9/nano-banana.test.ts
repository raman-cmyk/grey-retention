// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import type { BudgetLedger } from '@/features/ai/budget-ledger'
import type { V9Art } from './contracts'
import {
  checkNanoBanana,
  generateV9Image,
  nanoBananaModel
} from './nano-banana'

vi.mock('server-only', () => ({}))

const art: V9Art['images'][number] = {
  slot_id: 'hero',
  mode: 'edit_with_reference',
  reference_photo_ids: ['balm'],
  aspect_ratio: '2:3',
  prompt: 'Place the real balm on a mossy rock.',
  safe_area: 'The bottom two thirds.',
  subject_size: '50% wide.',
  label_text: ['HeavenTallow', 'UNSCENTED'],
  crop_plan: {
    slot_box_px: { w: 600, h: 900 },
    zoom: 1,
    focal_point: { x: 0.5, y: 0.64 },
    fade_edge: null,
    note: ''
  },
  must_not: ['extra text'],
  check_after: ['the label matches']
}
const photo = { mediaType: 'image/png' as const, base64: 'b3duZWQ=' }
const previous = { mediaType: 'image/png' as const, base64: 'cHJldmlvdXM=' }
const newImage = { mediaType: 'image/png' as const, base64: 'Z2VuZXJhdGVk' }
const documentedExposureMicro = 1_179_648
const job = {
  tenant: '00000000-0000-4000-8000-000000000001',
  group: {
    kind: 'reference-email' as const,
    id: '00000000-0000-4000-8000-000000000002'
  },
  operationId: 'reference-v9-image-hero-attempt-2',
  art,
  owned: new Map([['balm', photo]]),
  previous,
  edit: 'Keep the room and make the jar label exact.'
}
const receipt = (usage = true) =>
  Response.json({
    candidates: [
      {
        content: {
          parts: [
            {
              thought: true,
              inlineData: { mimeType: 'image/png', data: 'aW50ZXJpbQ==' }
            },
            {
              inlineData: {
                mimeType: newImage.mediaType,
                data: newImage.base64
              }
            }
          ]
        }
      }
    ],
    ...(usage
      ? {
          usageMetadata: {
            promptTokenCount: 1000,
            candidatesTokenCount: 1680,
            thoughtsTokenCount: 10,
            candidatesTokensDetails: [{ modality: 'IMAGE', tokenCount: 1680 }]
          }
        }
      : {})
  })
const ledger = () => ({
  reserve: vi.fn<BudgetLedger['reserve']>(async () => ({
    ok: true,
    reservationId: 'reserved'
  })),
  settle: vi.fn<BudgetLedger['settle']>()
})
describe('metered Nano Banana reference edits', () => {
  it('checks model metadata without requesting generation', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response('{}'))
    await expect(checkNanoBanana('server-key', fetch)).resolves.toEqual({
      ready: true,
      model: nanoBananaModel
    })
    expect(fetch.mock.calls[0]![0]).not.toContain(':generateContent')
  })

  it('uses the previous image first, binds the existing ledger, and saves measured image usage', async () => {
    const budget = ledger()
    const fetch = vi.fn<typeof globalThis.fetch>(async () => receipt())
    await expect(
      generateV9Image(job, { ledger: budget, key: 'server-key', fetch })
    ).resolves.toEqual({
      image: newImage,
      costMicro: 51_975
    })
    expect(budget.reserve).toHaveBeenCalledWith(
      expect.objectContaining({ budgetGroup: job.group, feature: 'assets' })
    )
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toContain(nanoBananaModel + ':generateContent')
    const body = JSON.parse(String(init!.body))
    expect(
      body.contents[0].parts.map(
        (p: { inlineData?: { data: string } }) => p.inlineData?.data
      )
    ).toEqual([previous.base64, photo.base64, undefined])
    expect(body.contents[0].parts[2].text).toContain('UNSCENTED')
    expect(body.generationConfig.imageConfig).toEqual({
      aspectRatio: '2:3',
      imageSize: '2K'
    })
    expect(budget.settle).toHaveBeenCalledWith(
      expect.objectContaining({
        actualMicro: 51_975,
        report: expect.objectContaining({
          outputTokens: 1690,
          model: nanoBananaModel
        })
      })
    )
  })

  it('rejects unowned inputs before spending and holds usage when the reply is ambiguous', async () => {
    const budget = ledger()
    const fetch = vi.fn<typeof globalThis.fetch>(async () => receipt(false))
    await expect(
      generateV9Image(
        { ...job, owned: new Map() },
        { ledger: budget, key: 'server-key', fetch }
      )
    ).rejects.toThrow('owned inventory')
    expect(budget.reserve).not.toHaveBeenCalled()
    await expect(
      generateV9Image(job, { ledger: budget, key: 'server-key', fetch })
    ).rejects.toThrow('reservation stays held')
    expect(budget.reserve).toHaveBeenCalledTimes(1)
    expect(budget.settle).not.toHaveBeenCalled()
  })

  it('uses aggregate output tokens for an image-only response without modality details', async () => {
    const budget = ledger()
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      const response = await receipt().json()
      delete response.usageMetadata.candidatesTokensDetails
      return Response.json(response)
    })
    await expect(
      generateV9Image(
        { ...job, reconcileUnreportedUsage: true },
        { ledger: budget, key: 'server-key', fetch }
      )
    ).resolves.toEqual({ image: newImage, costMicro: 51_975 })
    expect(budget.settle).toHaveBeenCalledWith(
      expect.objectContaining({
        actualMicro: 51_975,
        report: expect.objectContaining({
          billing: 'usage',
          outputTokens: 1690
        })
      })
    )
  })

  it('keeps a valid client image and records unconfirmed usage without leaving a hold', async () => {
    const budget = ledger()
    const fetch = vi.fn<typeof globalThis.fetch>(async () => receipt(false))
    await expect(
      generateV9Image(
        { ...job, reconcileUnreportedUsage: true },
        { ledger: budget, key: 'server-key', fetch }
      )
    ).resolves.toEqual({ image: newImage, costMicro: documentedExposureMicro })
    expect(budget.settle).toHaveBeenCalledWith(
      expect.objectContaining({
        actualMicro: documentedExposureMicro,
        report: expect.objectContaining({
          billing: 'unknown',
          reportedCostMicro: null,
          outcome: 'ok'
        })
      })
    )
  })

  it('settles an interrupted client request once and reports that usage is unconfirmed', async () => {
    const budget = ledger()
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      throw new Error('timeout')
    })
    await expect(
      generateV9Image(
        { ...job, reconcileUnreportedUsage: true },
        { ledger: budget, key: 'server-key', fetch }
      )
    ).rejects.toThrow('Usage was recorded as unconfirmed')
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(budget.settle).toHaveBeenCalledWith(
      expect.objectContaining({
        actualMicro: documentedExposureMicro,
        report: expect.objectContaining({
          billing: 'unknown',
          reportedCostMicro: null,
          outcome: 'failed'
        })
      })
    )
  })
})
