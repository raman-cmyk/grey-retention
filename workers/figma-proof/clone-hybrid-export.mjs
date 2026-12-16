import { readFile, writeFile, mkdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { nativeHybridCaptureCode } from '../../features/figma-design/clone-hybrid-capture.ts'
import {
  hybridCloneGrid,
  hybridGridHtml
} from '../../features/figma-design/clone-hybrid-grid.ts'
import {
  nativeFlatColour,
  nativeSlicePixels
} from '../../features/figma-design/clone-hybrid-pixels.ts'
import { cloneExportFontCss } from '../../features/figma-design/clone-export-fonts.ts'
import { atomicJson, runStage } from './run-stage.mjs'
import { resultObject } from './proof-policy.mjs'
import { inlineAssets } from './inline-assets.mjs'
const weight = (style) => {
  const n = style.toLowerCase().replace(/[^a-z]/g, '')
  return /black|heavy/.test(n)
    ? 900
    : /extrabold|ultrabold/.test(n)
      ? 800
      : /semibold|demibold/.test(n)
        ? 600
        : /bold/.test(n)
          ? 700
          : /medium/.test(n)
            ? 500
            : /extralight|ultralight/.test(n)
              ? 200
              : /thin/.test(n)
                ? 100
                : /light/.test(n)
                  ? 300
                  : 400
}
/** C10 consumes actual saved native values and real 2× render slices. Ordinary flat text remains HTML. */
export async function exportMeasuredClone({
  directory,
  job,
  built,
  folder,
  round = 0,
  uploadArtwork,
  perform = runStage,
  log = () => {}
}) {
  if (typeof uploadArtwork !== 'function')
    throw Error('clone_hybrid_uploader_required')
  const outputFolder = join(folder, 'hybrid-' + round)
  await mkdir(outputFolder, { recursive: true, mode: 0o700 })
  const capture = async (sectionNodeId, tag, hideElementIds) => {
    const path = join(outputFolder, tag + '.json'),
      imagePath = join(outputFolder, tag + '.png'),
      input = {
        tenantId: job.tenant_id,
        jobId: job.id,
        pageId: built.pageId,
        rootId: built.assembly.rootId,
        sectionNodeId,
        ...(hideElementIds ? { hideElementIds } : {})
      },
      fingerprint = createHash('sha256')
        .update(JSON.stringify(input))
        .digest('hex')
    try {
      const saved = JSON.parse(await readFile(path, 'utf8'))
      if (saved.fingerprint !== fingerprint)
        throw Error('clone_export_inputs_changed')
      const png = await readFile(imagePath)
      if (createHash('sha256').update(png).digest('hex') !== saved.digest)
        throw Error('clone_export_render_changed')
      return { data: saved.data, png }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    const stage = 'hybrid-' + job.id.slice(0, 8) + '-' + round + '-' + tag,
      code = nativeHybridCaptureCode(input),
      result = await perform(
        directory,
        stage,
        {
          tool: 'use_figma',
          args: {
            fileKey: built.fileKey,
            sessionId: built.sessionId,
            code,
            skillNames: 'figma-use,figma-generate-design',
            description: 'Export saved native layers and 2x graphic slices'
          }
        },
        { fileKey: built.fileKey, code }
      ),
      data = resultObject(result.provider),
      images = inlineAssets(result.provider)
    if (
      result.execution.costUsd !== 0 ||
      images.length !== 1 ||
      (hideElementIds && !data.temporaryNodesRemoved)
    )
      throw Error('clone_hybrid_capture_incomplete')
    const png = images[0].bytes
    await writeFile(imagePath, png, { mode: 0o600 })
    await atomicJson(path, {
      fingerprint,
      data,
      digest: createHash('sha256').update(png).digest('hex')
    })
    await unlink(join(directory, stage + '.intent.json'))
    return { data, png }
  }
  const sections = [],
    allLinks = new Set(),
    fonts = new Map(),
    liveIds = []
  for (const section of built.assembly.sections) {
    const original = await capture(section.id, 'read-' + section.index),
      data = original.data
    if (data.layers.some((n) => n.flag || !n.visible))
      throw Error('clone_hybrid_unresolved_native_layer')
    const candidates = data.layers.filter(
      (n) =>
        n.type === 'TEXT' &&
        Math.abs(n.rotation) < 0.01 &&
        n.effects === 0 &&
        n.runs.every(
          (r) => r.colour && r.lineHeight && r.letterSpacing !== null
        ) &&
        n.box.x >= 0 &&
        n.box.y >= 0 &&
        n.box.x + n.box.width <= data.width + 0.01 &&
        n.box.y + n.box.height <= data.height + 0.01
    )
    const clean = await capture(
        section.id,
        'clean-' + section.index,
        candidates.map((n) => n.id)
      ),
      texts = []
    for (const n of candidates) {
      const background = await nativeFlatColour(
        await nativeSlicePixels(clean.png, n.box)
      )
      if (background)
        texts.push({
          id: n.id,
          box: n.box,
          background,
          link: n.link,
          align: n.align,
          runs: n.runs.map((r) => ({
            text: r.text,
            family: r.family,
            size: r.size,
            weight: weight(r.style),
            italic: /italic|oblique/i.test(r.style),
            decoration: r.decoration ?? 'none',
            colour: r.colour,
            lineHeight: r.lineHeight,
            letterSpacing: r.letterSpacing
          }))
        })
    }
    const graphics =
        texts.length === candidates.length
          ? clean
          : await capture(
              section.id,
              'graphics-' + section.index,
              texts.map((n) => n.id)
            ),
      links = data.layers
        .filter((n) => n.link)
        .map((n) => ({
          id: n.id,
          box: n.box,
          url: n.link,
          alt: n.alt || n.text || 'Shop this item'
        })),
      grid = hybridCloneGrid(data.width, data.height, texts, links),
      slices = {}
    const cachePath = join(outputFolder, 'slices-' + section.index + '.json')
    let saved = {}
    try {
      saved = JSON.parse(await readFile(cachePath, 'utf8'))
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    for (const cell of grid.cells.filter((c) => !c.text)) {
      const png = await nativeSlicePixels(graphics.png, cell.box),
        flat = await nativeFlatColour(png)
      if (flat) {
        cell.background = flat
        cell.sliceKey = null
        continue
      }
      const digest = createHash('sha256').update(png).digest('hex'),
        key = cell.sliceKey
      if (saved[key] && saved[key].digest !== digest)
        throw Error('clone_export_slice_changed')
      if (!saved[key]) {
        const artifact = await uploadArtwork({
          nodeId: section.id,
          mediaType: 'image/png',
          base64: png.toString('base64')
        })
        if (
          artifact.nodeId !== section.id ||
          !artifact.url?.startsWith('https://')
        )
          throw Error('clone_export_slice_upload_invalid')
        saved[key] = { digest, url: artifact.url }
        await atomicJson(cachePath, saved)
      }
      slices[key] = saved[key].url
      const covered = data.layers.filter(
        (n) =>
          n.type === 'TEXT' &&
          !texts.some((t) => t.id === n.id) &&
          n.box.x < cell.box.x + cell.box.width &&
          n.box.x + n.box.width > cell.box.x &&
          n.box.y < cell.box.y + cell.box.height &&
          n.box.y + n.box.height > cell.box.y
      )
      cell.alt =
        covered.map((n) => n.text).join(' ') || cell.alt || 'Design detail'
    }
    for (const n of links) allLinks.add(n.url)
    liveIds.push(...texts.map((n) => n.id))
    for (const t of texts)
      for (const r of t.runs)
        fonts.set(r.family + '|' + r.weight + '|' + r.italic, {
          family: r.family,
          weight: r.weight,
          italic: r.italic
        })
    const html = hybridGridHtml(grid, slices)
    sections.push({
      index: section.index,
      nodeId: section.id,
      width: data.width,
      height: data.height,
      html,
      liveTextIds: texts.map((n) => n.id),
      nativeLayerCount: data.layers.length,
      sliceCount: Object.keys(slices).length,
      nativeDigest: createHash('sha256').update(original.png).digest('hex')
    })
    log({
      exported: section.index,
      liveText: texts.length,
      slices: Object.keys(slices).length
    })
  }
  const fontCss = await cloneExportFontCss([...fonts.values()])
  const html =
    '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' +
    fontCss +
    '</style></head><body style="margin:0;padding:0">' +
    sections.map((s) => s.html).join('') +
    '</body></html>'
  await writeFile(join(outputFolder, 'desktop.html'), html, { mode: 0o600 })
  await atomicJson(join(outputFolder, 'export.json'), {
    sections,
    links: [...allLinks],
    liveIds,
    htmlDigest: createHash('sha256').update(html).digest('hex')
  })
  return { html, links: [...allLinks], sections, liveIds, folder: outputFolder }
}
