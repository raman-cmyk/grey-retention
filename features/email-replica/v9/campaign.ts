import 'server-only'
import type { Json } from '@/lib/supabase/database.types'
import { readCloneRuntime } from '@/features/figma-design/clone-stage-store'
import type { CloneTenantConfig } from '@/features/figma-design/clone-v2'
import { ownStoreSource } from '@/features/onboarding/store-source'
import { setupReference } from '@/features/campaign-workspace/setup-reference'
import { readReferenceOriginal } from '@/features/campaign-workspace/reference-layout'
import {
  campaignRpc,
  saveCampaignProgress,
  storeCampaignFile,
  type CampaignDb
} from '../campaign-store'
import type { ReferenceCampaign } from '../campaign-contract'
import { sonnetV9Policy } from './budget'
import {
  claudeDesignModel,
  claudePreparationModel
} from '@/lib/providers/anthropic'
import { createV9CampaignBackend } from './campaign-backend'
import { prepareV9Campaign, type V9PreparedCampaign } from './campaign-input'
import { V9CampaignStorage, V9Yield } from './campaign-storage'
import { v9GrosRuntime } from './gros'
import { runV9Design } from './run'
import {
  assertV9CatalogUnchanged,
  catalogProductsForV9,
  v9ProductProofVersion
} from './product-catalog'

type SavedV9 = { completed?: number }
async function checkCatalog(
  db: CampaignDb,
  row: ReferenceCampaign,
  prep: V9PreparedCampaign,
  config: CloneTenantConfig['referenceV9']
) {
  if (prep.productProofVersion !== v9ProductProofVersion)
    throw new Error(
      'This saved design predates product verification. Start a new design to check the featured products.'
    )
  if (setupReference(row.checkpoint)?.omitPrices !== prep.task.omit_prices)
    throw new Error(
      'The approved pricing instructions changed. Start a new design to apply them.'
    )
  const store = await ownStoreSource(db).read(row.tenant_id, {
    keep: prep.task.featured_products
  })
  const current = catalogProductsForV9(
    store,
    prep.task.featured_products,
    config?.productLabels,
    row.id
  )
  assertV9CatalogUnchanged(prep.brand.evidence.products, current)
}

/** Called only after the server has authorized this exact tenant and owner. */
export async function verifiedV9Draft(db: CampaignDb, row: ReferenceCampaign) {
  const proof = row.checkpoint.v9 as
    { productProofVersion?: number } | undefined
  if (
    row.state !== 'ready' ||
    !row.draft ||
    proof?.productProofVersion !== v9ProductProofVersion
  )
    throw new Error(
      'Finish product verification before downloading this design.'
    )
  const [prep, active] = await Promise.all([
    new V9CampaignStorage(db, row).read<V9PreparedCampaign>('prepared.json'),
    readCloneRuntime(db, row.tenant_id)
  ])
  if (!prep)
    throw new Error(
      'This draft has no saved product evidence. Create a verified design before downloading.'
    )
  await checkCatalog(db, row, prep, active?.referenceV9)
  return row.draft
}

export async function runV9Campaign(
  db: CampaignDb,
  row: ReferenceCampaign,
  checkpoint: Record<string, unknown>,
  config?: CloneTenantConfig['referenceV9']
) {
  const cp = { ...checkpoint, referenceEngine: 'v9_html', autopilotHold: true }
  const storage = new V9CampaignStorage(db, row)
  const save = (patch: Record<string, unknown>, release = false) =>
    saveCampaignProgress(db, row, { ...patch, checkpoint: cp }, release)
  const count = (checkpoint.v9 as SavedV9 | undefined)?.completed ?? 0
  try {
    if (row.state === 'capturing') {
      await save({
        progress: 'Checking the campaign brief, brand and reference for v9'
      })
      const cached = await storage.read<V9PreparedCampaign>('prepared.json')
      const prep = cached ?? (await prepareV9Campaign(db, row, config))
      if (cached) await checkCatalog(db, row, cached, config)
      else await storage.write('prepared.json', prep)
      const sourcePath = await storeCampaignFile(
        db,
        row,
        'v9-reference.jpg',
        Buffer.from(prep.reference.images[0]!.base64, 'base64'),
        'image/jpeg'
      )
      await save(
        {
          state: 'generating',
          source_path: sourcePath,
          progress: 'Preparing the v9 reference map'
        },
        true
      )
      return
    }
    if (row.state !== 'generating')
      throw new Error('This saved v9 campaign has an unexpected design state.')
    if (
      row.checkpoint.v9Image !== true &&
      !(await readReferenceOriginal(db, row.tenant_id, row.reference_id))
    )
      throw new Error('The reference is no longer available to this workspace.')
    const prep = await storage.read<V9PreparedCampaign>('prepared.json')
    if (!prep) throw new Error('The v9 reference package is unavailable.')
    await checkCatalog(db, row, prep, config)
    storage.singleDispatch = !!prep.executionPolicy
    const backend = createV9CampaignBackend(db, row, prep, storage)
    // One stable identity per design. Reopening a campaign does not reissue an
    // interrupted call or create a new budget for its saved inputs.
    const result = await runV9Design(
      prep.reference,
      prep.brand,
      prep.task,
      v9GrosRuntime(db, {
        tenant: row.tenant_id,
        design: row.id,
        revision: 1,
        executionPolicy: prep.executionPolicy,
        referenceEvidence: await storage.referenceEvidence(),
        backend
      })
    )
    if (!result.passed && result.rendered.product_issues?.length) {
      await save(
        {
          state: 'failed',
          draft: null,
          phone_path: null,
          image_path: null,
          progress: 'Product verification blocked the draft',
          error: result.rendered.product_issues
            .slice(0, 3)
            .join(' ')
            .slice(0, 760)
        },
        true
      )
      return
    }
    const active = await readCloneRuntime(db, row.tenant_id)
    await checkCatalog(db, row, prep, active?.referenceV9)
    const artifact = backend.artifact()
    if (!artifact || Buffer.byteLength(JSON.stringify(artifact.draft)) > 58000)
      throw new Error(
        'The v9 draft is unavailable or exceeds the campaign draft size limit.'
      )
    const image = await storeCampaignFile(
      db,
      row,
      'v9-phone.jpg',
      Buffer.from(artifact.preview, 'base64'),
      'image/jpeg'
    )
    if (!result.passed) {
      const sections = result.unprovenSections ?? []
      if (sections.length)
        Object.assign(cp, {
          v9: { completed: count + storage.completed, layoutPreview: true }
        })
      await save(
        {
          state: 'failed',
          draft: null,
          phone_path: image,
          image_path: null,
          progress: sections.length
            ? 'Phone preview ready for review'
            : 'V9 review stopped with a saved preview',
          error: sections.length
            ? `The phone preview is ready. The reference redraw still differs in ${sections.length === 1 ? 'section' : 'sections'} ${sections.join(', ')}. A closer match is required before export.`
            : 'The review stopped improving. The phone preview and review are saved for inspection.'
        },
        true
      )
      return
    }
    Object.assign(cp, {
      v9: {
        completed: count + storage.completed,
        reviewScore: result.review.overall_score,
        productProofVersion: v9ProductProofVersion
      },
      limitations: artifact.limitations,
      modelProvider: 'anthropic',
      modelName:
        prep.executionPolicy === sonnetV9Policy
          ? claudePreparationModel
          : claudeDesignModel
    })
    await save(
      {
        state: 'ready',
        draft: artifact.draft,
        phone_path: image,
        image_path: null,
        progress: 'Your v9 mobile HTML draft is ready',
        error: null
      },
      true
    )
  } catch (error) {
    if (error instanceof V9Yield && storage.completed > 0) {
      const done = await campaignRpc(db)('save_reference_v9_progress', {
        campaign: row.id,
        lease: row.lease_token!,
        patch: {
          state: 'generating',
          progress: `GROS v9 · next ${error.stage}`,
          checkpoint: { ...cp, v9: { completed: count + storage.completed } }
        } as Json
      })
      if (done.error)
        throw new Error('The v9 lease changed while saving progress.')
      return
    }
    if (error instanceof V9Yield) {
      await save({ progress: 'The next v9 step is queued' }, true)
      return
    }
    if (storage.completed > 0)
      Object.assign(cp, { v9: { completed: count + storage.completed } })
    const detail =
      error instanceof Error ? error.message : 'The v9 draft could not finish.'
    const unknown =
      /needs a status check|requires a status check|usage reservation stays held|unconfirmed usage/i.test(
        detail
      )
    await save(
      {
        state: unknown ? 'unknown' : 'failed',
        progress: unknown
          ? 'A v9 model request needs a status check'
          : 'V9 saved its progress',
        error: detail.slice(0, 760)
      },
      true
    )
  }
}
