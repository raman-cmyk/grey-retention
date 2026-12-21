import { readFile, mkdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import {
  brandArchiveSchema,
  archiveRevision,
  archiveUrls,
  archiveCanvasCode,
  knowledgeParts,
  knowledgeCanvasCode
} from '../../features/figma-design/archive.ts'
import { syncAssets } from './asset-cache.mjs'
import { runStage, atomicJson } from './run-stage.mjs'
import { resultObject } from './proof-policy.mjs'
export async function syncBrandArchive(directory, input, perform = runStage) {
  const archive = brandArchiveSchema.parse(input.archive),
    revision = archiveRevision(archive),
    folder = join(directory, 'brands', archive.tenantId)
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const binding = JSON.parse(
    await readFile(join(folder, 'workspace.json'), 'utf8')
  )
  if (binding.tenantId !== archive.tenantId || !binding.fileKey)
    throw new Error('brand_workspace_required')
  const path = join(folder, 'archive-' + revision + '.json')
  let progress = { revision, assetBatch: 0, knowledgeBatch: 0, done: false }
  try {
    progress = JSON.parse(await readFile(path, 'utf8'))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  if (progress.done) return progress
  const urls = archiveUrls(archive)
  const cache = await syncAssets({
    directory,
    folder,
    fileKey: binding.fileKey,
    sessionId: input.sessionId,
    urls,
    allowedHosts: input.assetHosts,
    allowMissing: true,
    perform
  })
  progress.failures = cache.failures
  progress.totalImages = urls.length
  progress.totalRecords = archive.assets.length
  progress.uploadedImages = urls.filter((url) => cache.images[url]).length
  const save = () => atomicJson(path, progress)
  await save()
  for (
    let offset = progress.assetBatch * 12;
    offset < urls.length;
    offset += 12
  ) {
    const code = archiveCanvasCode(archive, cache.images, offset, 12),
      stage =
        'archive-' + revision.slice(0, 12) + '-assets-' + progress.assetBatch
    const { provider, execution } = await perform(
      directory,
      stage,
      {
        tool: 'use_figma',
        args: {
          fileKey: binding.fileKey,
          sessionId: input.sessionId,
          code,
          skillNames: 'figma-use',
          description: 'Sync full brand image archive'
        }
      },
      { fileKey: binding.fileKey, code }
    )
    const data = resultObject(provider)
    if (execution.costUsd !== 0 || data.revision !== revision)
      throw new Error('archive_evidence_failed')
    progress.pageId = data.pageId
    progress.assetBatch++
    await save()
    await unlink(join(directory, stage + '.intent.json'))
  }
  const parts = knowledgeParts(archive)
  for (
    let offset = progress.knowledgeBatch * 4;
    offset < parts.length;
    offset += 4
  ) {
    const code = knowledgeCanvasCode(archive, offset, 4),
      stage =
        'archive-' +
        revision.slice(0, 12) +
        '-knowledge-' +
        progress.knowledgeBatch
    const { provider, execution } = await perform(
      directory,
      stage,
      {
        tool: 'use_figma',
        args: {
          fileKey: binding.fileKey,
          sessionId: input.sessionId,
          code,
          skillNames: 'figma-use',
          description: 'Sync full brand knowledge and provenance'
        }
      },
      { fileKey: binding.fileKey, code }
    )
    const data = resultObject(provider)
    if (
      execution.costUsd !== 0 ||
      data.processed !== parts.slice(offset, offset + 4).length
    )
      throw new Error('knowledge_evidence_failed')
    progress.knowledgeBatch++
    await save()
    await unlink(join(directory, stage + '.intent.json'))
  }
  progress.done = true
  progress.complete = cache.failures.length === 0
  progress.knowledgeParts = parts.length
  await save()
  return progress
}
