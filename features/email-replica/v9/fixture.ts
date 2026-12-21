import 'server-only'
import { z } from 'zod'
import sharp from 'sharp'
import { campaignTable, type CampaignDb } from '../campaign-store'
import { referenceCampaignSchema } from '../campaign-contract'
import { V9CampaignStorage } from './campaign-storage'

export const v9ImageFixture = z.strictObject({
  campaign: z.uuid(),
  title: z.string().trim().min(1).max(120),
  base64: z.base64().min(16).max(3600000),
  canvasWidth: z.int().min(100).max(1200),
  words: z.array(
    z.strictObject({
      text: z.string().min(1).max(200),
      box: z.strictObject({
        x: z.number().min(0),
        y: z.number().min(0),
        w: z.number().positive(),
        h: z.number().positive()
      })
    })
  )
})

/** Staging is only possible for a specifically held campaign owned by an
 * active member. Uploading a source cannot release the campaign to a worker. */
export async function stageV9ImageFixture(db: CampaignDb, raw: unknown) {
  const input = v9ImageFixture.parse(raw)
  const response = await campaignTable(db)
    .select('*')
    .eq('id', input.campaign)
    .maybeSingle()
  const parsed = referenceCampaignSchema.safeParse(response.data)
  if (response.error || !parsed.success)
    throw new Error('The fixture campaign is unavailable.')
  const row = parsed.data
  if (
    row.state !== 'capturing' ||
    row.available_at !== 'infinity' ||
    row.lease_token ||
    row.checkpoint.referenceEngine !== 'v9_html' ||
    row.checkpoint.v9Image !== true ||
    row.draft
  )
    throw new Error('Only an unstarted v9 image campaign accepts a fixture.')
  const membership = await db
    .from('tenant_memberships')
    .select('profile_id')
    .eq('tenant_id', row.tenant_id)
    .eq('profile_id', row.actor_id)
    .eq('role', 'owner')
    .eq('status', 'active')
    .maybeSingle()
  if (membership.error || !membership.data)
    throw new Error('The fixture campaign owner is unavailable.')
  const meta = await sharp(Buffer.from(input.base64, 'base64'), {
    limitInputPixels: 60000000
  }).metadata()
  if (
    !meta.width ||
    !meta.height ||
    !['png', 'jpeg'].includes(meta.format) ||
    (meta.pages ?? 1) > 1 ||
    input.words.some(
      ({ box }) => box.x + box.w > meta.width! || box.y + box.h > meta.height!
    )
  )
    throw new Error('The image or its OCR coordinates are invalid.')
  const storage = new V9CampaignStorage(db, row)
  if (await storage.read('fixture.json'))
    throw new Error('This campaign already has a staged image.')
  await storage.write('fixture.json', input)
  return {
    staged: true,
    canvasWidth: input.canvasWidth,
    captureScale: meta.width / input.canvasWidth
  }
}
