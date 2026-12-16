import { readFile, mkdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { atomicJson, runStage } from './run-stage.mjs'
import { resultObject } from './proof-policy.mjs'
import { prepareMeasuredClone } from './clone-source-workflow.mjs'
import { planMeasuredClone } from './clone-planning-workflow.mjs'
import { buildMeasuredClone } from './clone-native-workflow.mjs'
import { uploadCloneGlyphs } from './clone-glyph-upload.mjs'

export async function cloneSession({
  directory,
  job,
  binding,
  perform = runStage
}) {
  const path = join(directory, 'clones', job.id, 'session.json'),
    fileKey = binding.fileKey
  try {
    const saved = JSON.parse(await readFile(path, 'utf8'))
    if (saved.fileKey !== fileKey) throw Error('clone_session_file_changed')
    return z.uuid().parse(saved.sessionId)
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  const stage = 'clone-session-' + job.id,
    result = await perform(
      directory,
      stage,
      { tool: 'create_session', args: { fileKey } },
      { fileKey }
    )
  if (result.execution.costUsd !== 0) throw Error('unexpected_model_usage')
  const sessionId = z.uuid().parse(resultObject(result.provider).sessionId)
  await atomicJson(path, { fileKey, sessionId })
  await unlink(join(directory, stage + '.intent.json'))
  return sessionId
}

/** The same leased job owns every paid checkpoint, native write, review and final export. */
export async function runMeasuredClone({
  directory,
  job,
  call,
  sessionId,
  finishExport,
  source = prepareMeasuredClone,
  plan = planMeasuredClone,
  build = buildMeasuredClone,
  glyphs = uploadCloneGlyphs,
  connect = cloneSession,
  log = () => {}
}) {
  if (job.request.cloneV2 !== true || job.request.intent !== 'exact-clone')
    throw Error('clone_staged_job_required')
  const binding = z
    .object({
      tenantId: z.uuid(),
      fileKey: z.string().min(5),
      planKey: z.string(),
      pages: z.array(z.object({ id: z.string(), name: z.string() })).min(3)
    })
    .parse(job.request.workspaceBinding)
  if (
    binding.tenantId !== job.tenant_id ||
    binding.planKey !== job.request.planKey
  )
    throw Error('wrong_workspace_binding')
  await mkdir(join(directory, 'clones', job.id), {
    recursive: true,
    mode: 0o700
  })
  const prepared = await source({ directory, job, call, log })
  if (prepared.status !== 'prepared') return prepared
  await call({ action: 'refresh-assets', round: 0 })
  sessionId ??= await connect({ directory, job, binding })
  const planned = await plan({
    directory,
    job,
    binding,
    sessionId,
    sections: prepared.sections,
    call,
    log
  })
  if (planned.status !== 'planned') return planned
  const built = await build({
      directory,
      job,
      binding,
      sessionId,
      planned,
      objectMasks: prepared.objectMasks,
      log
    }),
    desktop = await readFile(join(planned.folder, 'figma-desktop.png')),
    figma = {
      fileKey: built.fileKey,
      frameId: built.assembly.rootId,
      url: built.url
    }
  await call({
    action: 'native-result',
    round: 0,
    figma,
    readback: built.evidence.sections,
    assetReceipts: Object.fromEntries(
      Object.entries(built.assetReceipts).map(([url, a]) => [
        url,
        {
          nodeId: a.nodeId,
          imageHash: a.imageHash,
          sourceDigest: a.sourceDigest
        }
      ])
    ),
    previews: [{ mediaType: 'image/png', base64: desktop.toString('base64') }]
  })
  log({ stage: 'native-saved', sections: built.sections.length })
  await glyphs({ directory, job, planned, call })
  const identity = {
      round: 0,
      mapRound: planned.mapRound,
      copyRound: planned.copyRound
    },
    reviews = []
  for (const section of planned.designs) {
    const review = await call({
      action: 'review-section',
      ...identity,
      sectionId: section.section.id
    })
    reviews.push(review)
    log({ stage: 'review', section: review.sectionId, pass: review.pass })
  }
  const quality = await call({ action: 'review-whole', ...identity })
  if (!quality.pass) {
    await call({ action: 'flag-review', ...identity })
    return { status: 'flagged', stage: 'review', figma, quality, reviews }
  }
  if (typeof finishExport !== 'function')
    throw Error('clone_export_adapter_required')
  return finishExport({ directory, job, binding, planned, built, call, log })
}
