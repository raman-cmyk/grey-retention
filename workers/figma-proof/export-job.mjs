import { readFile, writeFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import {
  nativeExportCode,
  nativeEmailResult
} from '../../features/figma-design/export.ts'
import { runStage, atomicJson } from './run-stage.mjs'
import { resultObject } from './proof-policy.mjs'
import { inlineAssets } from './inline-assets.mjs'
export async function exportNativeJob(
  directory,
  packet,
  result,
  perform = runStage
) {
  const folder = join(directory, 'brands', packet.workspace.tenantId),
    binding = JSON.parse(await readFile(join(folder, 'workspace.json'), 'utf8'))
  const cached = join(folder, packet.jobId + '.export.json')
  try {
    return JSON.parse(await readFile(cached, 'utf8'))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  const frameId = result.campaign.frames[0].id,
    stage = 'export-' + packet.jobId
  const code = nativeExportCode({
    tenantId: packet.workspace.tenantId,
    frameId,
    pageId: binding.pages[2].id,
    allowedImages: packet.archive
      ? packet.archive.assets.map((a) => a.url)
      : Object.keys(
          JSON.parse(await readFile(join(folder, 'assets.json'), 'utf8')).images
        ),
    screenshots: result.campaign.frames.map((f) => f.id)
  })
  const { provider, execution } = await perform(
    directory,
    stage,
    {
      tool: 'use_figma',
      args: {
        fileKey: binding.fileKey,
        sessionId: result.sessionId,
        code,
        skillNames: 'figma-use',
        description: 'Export actual native Figma design and previews for GROS'
      }
    },
    { fileKey: binding.fileKey, code }
  )
  if (execution.costUsd !== 0) throw new Error('unexpected_model_usage')
  const native = nativeEmailResult(resultObject(provider), {
    tenantId: packet.workspace.tenantId,
    frameId,
    fileKey: binding.fileKey,
    subject: packet.subject ?? packet.workspace.name + ' · Your everyday',
    preview: packet.preview ?? ''
  })
  const images = inlineAssets(provider)
  if (images.length !== 2) throw new Error('both_native_previews_required')
  const previews = images.map((img) => ({
    mediaType: img.mediaType,
    base64: img.bytes.toString('base64')
  }))
  const output = {
    receipt: {
      draft: native.draft,
      figma: { ...native.figma, pages: binding.pages }
    },
    binding: {
      fileKey: binding.fileKey,
      planKey: binding.planKey,
      pages: binding.pages,
      ...(result.archive?.revision
        ? { archiveRevision: result.archive.revision }
        : {})
    },
    previews
  }
  if (
    result.archive?.pageId &&
    !binding.pages.some((p) => p.id === result.archive.pageId)
  ) {
    const pages = [
      ...binding.pages,
      { id: result.archive.pageId, name: '04 Brand Assets' }
    ]
    output.binding.pages = pages
    output.receipt.figma.pages = pages
  }
  await atomicJson(cached, output)
  await writeFile(join(folder, packet.jobId + '.html'), native.draft.html, {
    mode: 0o600
  })
  for (let i = 0; i < images.length; i++)
    await writeFile(
      join(
        folder,
        packet.jobId + (i ? '.phone.' : '.desktop.') + images[i].extension
      ),
      images[i].bytes,
      { mode: 0o600 }
    )
  await unlink(join(directory, stage + '.intent.json'))
  return output
}
