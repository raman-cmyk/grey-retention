import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import {
  createNativeCloneCode,
  buildNativeCloneSectionCode
} from '../../features/figma-design/clone-native-build.ts'
import { workspaceSchema } from '../../features/figma-design/workspace.ts'
import { atomicJson, runStage } from './run-stage.mjs'
import { resultObject } from './proof-policy.mjs'
import {
  cloneNativeReadbackCode,
  cloneNativeReadbackSchema
} from '../../features/figma-design/clone-native-readback.ts'
import { inlineAssets } from './inline-assets.mjs'
import { cloneAssetMetadata } from '../../features/figma-design/clone-asset-metadata.ts'
import { measureCloneObjectMasks } from '../../features/figma-design/clone-object-masks.ts'
import {
  orientedCloneSubject,
  placeCloneImage
} from '../../features/figma-design/clone-image-placement.ts'
import { syncAssets } from './asset-cache.mjs'
/** Each completed native write is checkpointed before advancing; uncertain writes stop. */
export async function buildMeasuredClone({
  directory,
  job,
  planned,
  binding,
  sessionId,
  objectMasks = {},
  perform = runStage,
  log = () => {}
}) {
  const workspace = workspaceSchema.parse(job.request.workspace),
    fileKey = binding.fileKey ?? binding.file_key,
    pageId = binding.pages[2].id,
    folder = planned.folder
  if (
    workspace.tenantId !== job.tenant_id ||
    (binding.tenantId && binding.tenantId !== job.tenant_id)
  )
    throw Error('wrong_brand_packet')
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const cached = async (name, input, execute) => {
    const path = join(folder, name + '.json'),
      fingerprint = createHash('sha256')
        .update(JSON.stringify(input))
        .digest('hex')
    try {
      const stored = JSON.parse(await readFile(path, 'utf8'))
      if (stored.fingerprint !== fingerprint)
        throw Error('clone_native_inputs_changed')
      return stored.output
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
    }
    const stage = 'clone-' + job.id.slice(0, 8) + '-' + name
    const output = await execute(stage)
    await atomicJson(path, { fingerprint, output })
    await unlink(join(directory, stage + '.intent.json'))
    return output
  }
  const use = async (stage, code, description) => {
    const result = await perform(
      directory,
      stage,
      {
        tool: 'use_figma',
        args: {
          fileKey,
          sessionId,
          code,
          skillNames: 'figma-use,figma-generate-design',
          description
        }
      },
      { fileKey, code }
    )
    if (result.execution.costUsd !== 0) throw Error('unexpected_model_usage')
    return result.provider
  }
  const structure = {
    tenantId: job.tenant_id,
    jobId: job.id,
    pageId,
    name: workspace.name,
    sections: planned.designs.map((d) => ({
      id: d.section.id,
      index: d.section.index,
      box: d.section.box
    }))
  }
  const assembly = await cached('assembly', structure, async (stage) =>
    resultObject(
      await use(
        stage,
        createNativeCloneCode(structure),
        'Assemble measured native email sections'
      )
    )
  )
  const urls = [
    ...new Set(
      planned.mapping.slots.flatMap((s) =>
        s.source === 'BRAND_ASSET' && s.asset_url ? [s.asset_url] : []
      )
    )
  ]
  const assets = await syncAssets({
    directory,
    folder: join(folder, 'assets'),
    fileKey,
    sessionId,
    urls,
    allowedHosts: job.request.assetHosts,
    inspect: cloneAssetMetadata,
    perform
  })
  const assetNodes = Object.fromEntries(
    Object.entries(assets.images).map(([url, v]) => [url, v.nodeId])
  )
  for (const url of urls) {
    const inspected = planned.designs[0]?.assetMetadata?.[url]
    if (
      !inspected?.sourceDigest ||
      assets.images[url]?.sourceDigest !== inspected.sourceDigest
    )
      throw Error('clone_asset_bytes_changed_since_inspection')
  }
  const sections = []
  for (const design of planned.designs) {
    const sectionNodeId = assembly.sections.find(
      (s) => s.index === design.section.index
    )?.id
    if (!sectionNodeId) throw Error('clone_section_assembly_missing')
    const imagePlacements = {}
    const products = design.elements.filter((e) => e.role === 'product_cutout')
    if (products.length) {
      const measured = await measureCloneObjectMasks(
        design.section.png,
        objectMasks[design.section.id]
      )
      if (
        measured.problems.length ||
        measured.objects.length !== products.length
      )
        throw Error('clone_native_unverified_product_masks')
      for (const e of products) {
        const object = measured.objects.find(
          (o) => design.section.id + ':' + o.id === e.id
        )
        if (
          !object ||
          JSON.stringify(object.box) !== JSON.stringify(e.box) ||
          object.rotation !== e.rotation
        )
          throw Error('clone_native_product_source_changed')
        const slot = planned.mapping.slots.find(
          (s) =>
            s.section_index === design.section.index && s.element_id === e.id
        )
        const asset = assets.images[slot?.asset_url]?.metadata
        if (
          !asset ||
          asset.sourceDigest !== assets.images[slot?.asset_url]?.sourceDigest
        )
          throw Error('clone_native_product_alpha_missing')
        imagePlacements[e.id] = placeCloneImage(
          orientedCloneSubject(
            object.mask,
            design.section.measurement.width,
            design.section.measurement.height,
            object.rotation
          ),
          asset,
          object.coverage * object.box.width * object.box.height
        )
      }
    }
    const input = {
      imagePlacements,
      tenantId: job.tenant_id,
      jobId: job.id,
      pageId,
      sectionNodeId,
      section: design.section,
      elements: design.elements,
      mapping: design.mapping,
      plan: design.plan,
      specs: design.specs,
      fits: design.fits,
      assetNodes,
      allowedLinks: design.allowedLinks,
      backgroundReference: design.backgroundReference
    }
    const built = {
      sectionIndex: design.section.index,
      sectionId: sectionNodeId,
      nodes: [],
      createdNodeIds: []
    }
    for (let offset = 0, total = Infinity; offset < total;) {
      let count = 12,
        code
      for (;;) {
        try {
          code = buildNativeCloneSectionCode({ ...input, offset, count })
          break
        } catch (error) {
          if (
            error.message !== 'clone_native_section_requires_path_batches' ||
            count === 1
          )
            throw error
          count = Math.max(1, Math.floor(count / 2))
        }
      }
      const chunk = await cached(
        'section-' + design.section.index + '-' + offset,
        {
          ...input,
          offset,
          count,
          section: { ...input.section, png: undefined }
        },
        async (stage) =>
          resultObject(
            await use(
              stage,
              code,
              'Build native ' +
                design.section.id +
                ' from its measured reference'
            )
          )
      )
      if (chunk.next <= offset || chunk.next > chunk.total)
        throw Error('clone_native_batch_progress')
      built.nodes.push(...chunk.nodes)
      built.createdNodeIds.push(...chunk.createdNodeIds)
      total = chunk.total
      offset = chunk.next
    }
    sections.push(built)
    log({ built: design.section.id, layers: built.nodes.length })
  }
  const evidence = await cached(
    'capture',
    { rootId: assembly.rootId, sections },
    async (stage) => {
      const code = `const d=${JSON.stringify({ tenant: job.tenant_id, pageId, jobId: job.id, rootId: assembly.rootId })};if(figma.root.getSharedPluginData('gros','tenant')!==d.tenant)throw Error('wrong_brand_file');await figma.setCurrentPageAsync(await figma.getNodeByIdAsync(d.pageId));const root=await figma.getNodeByIdAsync(d.rootId);if(!root||root.getSharedPluginData('gros','cloneJob')!==d.jobId)throw Error('wrong_clone_frame');${cloneNativeReadbackCode}const sections=root.children.map(readSection);await root.screenshot({scale:1,format:'png'});return {rootId:root.id,width:root.width,height:root.height,sections,createdNodeIds:[]};`
      const provider = await use(
          stage,
          code,
          'Read back and capture the actual saved native clone'
        ),
        images = inlineAssets(provider)
      if (images.length !== 1) throw Error('clone_native_capture_missing')
      await writeFile(join(folder, 'figma-desktop.png'), images[0].bytes, {
        mode: 0o600
      })
      const data = resultObject(provider)
      cloneNativeReadbackSchema.parse(data.sections)
      return {
        ...data,
        renderDigest: createHash('sha256').update(images[0].bytes).digest('hex')
      }
    }
  )
  return {
    fileKey,
    pageId,
    sessionId,
    assembly,
    sections,
    evidence,
    assetReceipts: assets.images,
    url:
      'https://www.figma.com/design/' +
      fileKey +
      '?node-id=' +
      assembly.rootId.replace(':', '-')
  }
}
