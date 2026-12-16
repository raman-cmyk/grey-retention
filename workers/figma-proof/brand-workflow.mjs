import { checkArtworks } from '../../features/figma-design/artwork.ts'
import { readFile, mkdir, unlink, rmdir } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import {
  workspaceSchema,
  workspaceCode,
  workspaceFileName,
  workspaceRevision
} from '../../features/figma-design/workspace.ts'
import {
  documentDesign,
  referenceDesign,
  referenceCanvasCode
} from '../../features/figma-design/reference.ts'
import {
  remixDesign,
  designProblems
} from '../../features/figma-design/remix.ts'
import { atomicJson, runStage } from './run-stage.mjs'
import { syncBrandArchive } from './archive-workflow.mjs'
import { originalReferenceCode } from '../../features/figma-design/reference-archive.ts'
import { syncAssets } from './asset-cache.mjs'
import { assertExactLayout } from '../../features/figma-design/exact-layout.ts'
import { resultObject } from './proof-policy.mjs'

/** Private operator/worker job adapter. No arbitrary browser code or model call. */
export async function runBrandDesign(directory, input, perform = runStage) {
  const workspace = workspaceSchema.parse(input.workspace)
  z.uuid().parse(input.jobId)
  z.uuid().parse(input.referenceId)
  if (!/^team::[0-9]+$/.test(input.planKey))
    throw new Error('team_plan_required')
  z.enum(['copy', 'remix', 'document']).parse(input.mode ?? 'copy')
  if (input.projectId !== undefined)
    z.string()
      .regex(/^[0-9]{1,30}$/)
      .parse(input.projectId)
  const design =
    input.mode === 'document'
      ? documentDesign(
          workspace,
          input.jobId,
          input.referenceId,
          input.document &&
            Object.fromEntries(
              Object.entries(input.document).filter(
                ([key]) => key !== 'artworks'
              )
            ),
          input.swap.source
        )
      : (input.mode === 'remix' ? remixDesign : referenceDesign)(
          workspace,
          input.jobId,
          input.referenceId,
          input.swap
        )
  if (input.intent === 'exact-clone') {
    if (
      input.mode !== 'document' ||
      !input.referenceImage?.base64 ||
      !input.exactPromptVersion
    )
      throw new Error('exact_clone_requires_original_and_planned_document')
    assertExactLayout(
      input.swap.source,
      design.blueprint,
      input.archive?.assets.map((a) => a.url) ?? []
    )
    design.artworks = checkArtworks(
      design.blueprint,
      input.document?.artworks,
      input.archive?.assets.map((a) => a.url) ?? []
    )
    design.assetUrls = [
      ...new Set([
        ...design.assetUrls,
        ...design.artworks.flatMap((a) =>
          a.layers.filter((l) => l.type === 'image').map((l) => l.src)
        )
      ])
    ]
    design.exactLayout = true
  }
  const problems =
    input.mode === 'document' ? [] : designProblems(design.blueprint)
  if (problems.length)
    throw new Error('design_quality_failed: ' + problems.join(','))
  const fingerprint = createHash('sha256')
    .update(JSON.stringify({ workspace, design, planKey: input.planKey }))
    .digest('hex')
  const folder = join(directory, 'brands', workspace.tenantId)
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const bindingPath = join(folder, 'workspace.json'),
    jobPath = join(folder, input.jobId + '.json')
  const load = async (path, fallback) => {
    try {
      return JSON.parse(await readFile(path, 'utf8'))
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
      return fallback
    }
  }
  let binding = await load(bindingPath, {
    tenantId: workspace.tenantId,
    planKey: input.planKey
  })
  if (!binding.fileKey && input.workspaceBinding) {
    const remote = z
      .object({
        tenantId: z.uuid(),
        fileKey: z.string().regex(/^[A-Za-z0-9_-]{5,128}$/),
        planKey: z.string(),
        pages: z
          .array(
            z.object({ id: z.string().regex(/^\d+:\d+$/), name: z.string() })
          )
          .min(3)
          .max(10)
      })
      .parse(input.workspaceBinding)
    if (
      remote.tenantId !== workspace.tenantId ||
      remote.planKey !== input.planKey
    )
      throw new Error('wrong_workspace_binding')
    binding = remote
    await atomicJson(bindingPath, binding)
  }
  if (
    binding.tenantId !== workspace.tenantId ||
    binding.planKey !== input.planKey
  )
    throw new Error('wrong_workspace_binding')
  const job = await load(jobPath, { fingerprint, next: 0 })
  if (
    job.fingerprint !== fingerprint ||
    !Number.isInteger(job.next) ||
    job.next < 0 ||
    job.next > 7
  )
    throw new Error('job_changed_or_invalid')
  const phases = [
    'identity',
    'file',
    'session',
    'guidelines',
    'reference',
    'campaign',
    'readback'
  ]
  // One brand at a time in this operator. runStage also holds the shared transport lock.
  const lock = join(directory, 'brand-workflow.lock')
  await mkdir(lock, { mode: 0o700 })
  try {
    await atomicJson(jobPath, job)
    while (job.next < phases.length) {
      const phase = phases[job.next]
      const stage = 'brand-' + fingerprint.slice(0, 16) + '-' + phase
      let request,
        approved = { fileKey: binding.fileKey, planKey: input.planKey }
      if (phase === 'file' && binding.fileKey) {
        job.next++
        await atomicJson(jobPath, job)
        continue
      }
      if (phase === 'identity') request = { tool: 'whoami', args: {} }
      if (phase === 'file') {
        approved = {
          ...approved,
          workspaceTenant: workspace.tenantId,
          workspaceFileName: workspaceFileName(workspace)
        }
        request = {
          tool: 'create_new_file',
          args: {
            planKey: input.planKey,
            editorType: 'design',
            fileName: workspaceFileName(workspace),
            ...(input.projectId ? { projectId: input.projectId } : {})
          }
        }
      }
      if (phase === 'session')
        request = {
          tool: 'create_session',
          args: {
            fileKey: binding.fileKey,
            description: 'Brand guidelines and reference-led email draft'
          }
        }
      if (['guidelines', 'reference', 'campaign', 'readback'].includes(phase)) {
        let code
        if (phase === 'guidelines') code = workspaceCode(workspace)
        if (phase === 'reference' && input.archive)
          job.archive = await syncBrandArchive(
            directory,
            {
              archive: input.archive,
              sessionId: job.sessionId,
              assetHosts: input.assetHosts
            },
            perform
          )
        if (phase === 'reference' && input.reference) {
          let imageNodeId
          if (input.referenceImage) {
            const source = 'gros:reference:' + input.referenceId
            const refs = await syncAssets({
              directory,
              folder: join(folder, 'references', input.referenceId),
              fileKey: binding.fileKey,
              sessionId: job.sessionId,
              urls: [source],
              prepared: {
                [source]: {
                  bytes: Buffer.from(input.referenceImage.base64, 'base64'),
                  mediaType: input.referenceImage.mediaType
                }
              },
              perform
            })
            imageNodeId = refs.images[source].nodeId
          }
          const sourceCode = originalReferenceCode({
            tenantId: workspace.tenantId,
            jobId: input.jobId,
            pageId: binding.pages[1].id,
            referenceId: input.referenceId,
            subject: input.reference.subject,
            sourceHtml: input.reference.html,
            imageNodeId
          })
          const sourceStage = 'source-' + fingerprint.slice(0, 16)
          if (!job.sourceArchive) {
            const original = await perform(
              directory,
              sourceStage,
              {
                tool: 'use_figma',
                args: {
                  fileKey: binding.fileKey,
                  sessionId: job.sessionId,
                  code: sourceCode,
                  skillNames: 'figma-use',
                  description: 'Archive selected source campaign'
                }
              },
              { fileKey: binding.fileKey, code: sourceCode }
            )
            job.sourceArchive = resultObject(original.provider)
            await atomicJson(jobPath, job)
            await unlink(join(directory, sourceStage + '.intent.json'))
          }
        }
        if (phase === 'reference')
          code = referenceCanvasCode(design, binding.pages[1].id, 'reference')
        if (phase === 'campaign') {
          const cache = await syncAssets({
            directory,
            folder,
            fileKey: binding.fileKey,
            sessionId: job.sessionId,
            urls: design.assetUrls,
            allowedHosts: input.assetHosts,
            perform
          })
          design.assetNodes = Object.fromEntries(
            design.assetUrls.map((url) => {
              if (!cache.images[url]?.nodeId)
                throw new Error('brand_asset_sync_required')
              return [url, cache.images[url].nodeId]
            })
          )
        }
        if (phase === 'campaign')
          code = referenceCanvasCode(design, binding.pages[2].id, 'campaign')
        if (phase === 'readback')
          code = `if(figma.root.getSharedPluginData('gros','tenant')!==${JSON.stringify(workspace.tenantId)})throw new Error('wrong_brand_file');const page=await figma.getNodeByIdAsync(${JSON.stringify(binding.pages[2].id)});await figma.setCurrentPageAsync(page);const frames=[];for(const f of ${JSON.stringify(job.campaign.frames)}){const n=await figma.getNodeByIdAsync(f.id);if(!n||n.type!=='FRAME')throw new Error('frame_missing');const texts=n.findAllWithCriteria({types:['TEXT']});frames.push({id:n.id,width:n.width,height:n.height,textCount:texts.length,brandRevision:n.getSharedPluginData('gros','brandRevision'),reference:n.getSharedPluginData('gros','reference'),overflows:texts.filter(t=>t.x<0||t.x+t.width>t.parent.width+1).map(t=>t.id)});}return {frames};`
        approved.code = code
        request = {
          tool: 'use_figma',
          args: {
            fileKey: binding.fileKey,
            sessionId: job.sessionId,
            code,
            skillNames: 'figma-use',
            description: 'GROS brand workspace / ' + phase
          }
        }
      }
      const { provider, execution } = await perform(
        directory,
        stage,
        request,
        approved
      )
      if (execution.costUsd !== 0) throw new Error('unexpected_model_usage')
      const data = resultObject(provider)
      if (phase === 'identity') {
        const plan = data.whoami?.plans?.find((p) => p.key === input.planKey)
        if (!plan || plan.seat !== 'Full' || plan.tier !== 'pro')
          throw new Error('professional_full_plan_required')
      }
      if (phase === 'file') {
        if (
          typeof data.file_key !== 'string' ||
          !/^[a-zA-Z0-9_-]{5,128}$/.test(data.file_key)
        )
          throw new Error('file_missing')
        binding.fileKey = data.file_key
        await atomicJson(bindingPath, binding)
      }
      if (phase === 'session') {
        z.uuid().parse(data.sessionId)
        job.sessionId = data.sessionId
      }
      if (phase === 'guidelines') {
        if (
          data.tenantId !== workspace.tenantId ||
          data.revision !== workspaceRevision(workspace) ||
          data.pages?.length !== 3
        )
          throw new Error('wrong_brand_evidence')
        binding.pages = data.pages
        binding.revision = data.revision
        await atomicJson(bindingPath, binding)
      }
      if (phase === 'reference' || phase === 'campaign') {
        if (
          data.jobId !== input.jobId ||
          data.frames?.length !== (phase === 'campaign' ? 2 : 1)
        )
          throw new Error('wrong_design_evidence')
        if (data.missingAssets?.length)
          throw new Error('brand_assets_missing_reconcile_receipt')
        job[phase] = data
      }
      if (phase === 'readback') {
        if (
          data.frames?.length !== 2 ||
          data.frames.some(
            (f, i) =>
              f.id !== job.campaign.frames[i].id ||
              f.width !== [600, 375][i] ||
              f.height <= 0 ||
              f.textCount < 1 ||
              f.brandRevision !== binding.revision ||
              f.reference !== input.referenceId ||
              f.overflows.length
          )
        )
          throw new Error('native_readback_failed')
        job.readback = data
      }
      job.next++
      await atomicJson(jobPath, job)
      await unlink(join(directory, stage + '.intent.json'))
    }
    return {
      passed: true,
      fileKey: binding.fileKey,
      pages: binding.pages,
      ...job,
      claudeCostUsd: 0
    }
  } finally {
    await rmdir(lock)
  }
}
