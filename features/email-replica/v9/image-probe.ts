import 'server-only'
import sharp from 'sharp'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import type { ClientDesignDb } from '@/features/client-design/store'
import { generateV9Image, nanoBananaModel } from './nano-banana'

export async function runGeminiImageProbe(db: ClientDesignDb) {
  const fixture = Buffer.from(
    '<svg width="256" height="256" xmlns="http://www.w3.org/2000/svg"><rect width="256" height="256" fill="#eee5d7"/><rect x="62" y="99" width="132" height="112" rx="12" fill="#efcf84"/><rect x="58" y="70" width="140" height="35" rx="8" fill="#593929"/><text x="128" y="156" font-size="30" text-anchor="middle" fill="#33231b">DEMO</text></svg>'
  )
  const reference = await sharp(fixture).png().toBuffer()
  const { image } = await generateV9Image(
    {
      tenant: null,
      syntheticProbe: true,
      operationId: 'ai:gemini-product-probe:2026-12-20',
      owned: new Map([
        [
          'fixture',
          { mediaType: 'image/png', base64: reference.toString('base64') }
        ]
      ]),
      art: {
        slot_id: 'probe',
        mode: 'edit_with_reference',
        reference_photo_ids: ['fixture'],
        aspect_ratio: '1:1',
        prompt:
          'Create a plain studio product photo of this fictional jar. Preserve the simple DEMO label.',
        label_text: ['DEMO'],
        safe_area: 'Leave space around the jar',
        subject_size: 'The jar should be visible entirely',
        must_not: ['Additional words'],
        check_after: ['DEMO label'],
        crop_plan: {
          slot_box_px: { w: 750, h: 750 },
          zoom: 1,
          focal_point: { x: 0.5, y: 0.5 },
          fade_edge: null,
          note: ''
        }
      }
    },
    { ledger: new SupabaseBudgetLedger(db) }
  )
  const { info } = await sharp(Buffer.from(image.base64, 'base64'), {
    limitInputPixels: 32_000_000
  })
    .resize({ width: 750 })
    .png()
    .toBuffer({ resolveWithObject: true })
  return { model: nanoBananaModel, width: info.width, height: info.height }
}
