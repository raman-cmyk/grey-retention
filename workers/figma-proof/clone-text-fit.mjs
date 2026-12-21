import sharp from 'sharp'
import { createHash } from 'node:crypto'
import { unlink, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  nativeMixedTextMeasureCode,
  nativeInkFitSchema
} from '../../features/figma-design/clone-native-text.ts'
import { runStage, atomicJson } from './run-stage.mjs'
import { resultObject } from './proof-policy.mjs'
import { inlineAssets } from './inline-assets.mjs'
/** Match the actual glyph ink to OCR boxes; Figma's font frame includes extra ascent/descent space. */
export async function measureNativeCloneText({
  directory,
  tenantId,
  pageId,
  fileKey,
  sessionId,
  jobId,
  round,
  specs,
  perform = runStage
}) {
  const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({ tenantId, pageId, fileKey, jobId, round, specs })
      )
      .digest('hex'),
    cachePath = join(directory, 'textfit-' + jobId + '-' + round + '.json')
  let cached = { fingerprint, offset: 0, receipts: [] }
  try {
    cached = JSON.parse(await readFile(cachePath, 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  if (
    cached.fingerprint !== fingerprint ||
    !Number.isInteger(cached.offset) ||
    cached.offset < 0 ||
    cached.offset > specs.length
  )
    throw Error('clone_text_fit_inputs_changed')
  const receipts = cached.receipts.map((r) => nativeInkFitSchema.parse(r))
  if (
    receipts.length !== cached.offset ||
    receipts.some(
      (r, i) =>
        r.id !== specs[i].id ||
        r.sectionIndex !== specs[i].sectionIndex ||
        JSON.stringify(r.box) !== JSON.stringify(specs[i].box)
    )
  )
    throw Error('clone_text_fit_cache_coverage')
  for (let offset = cached.offset; offset < specs.length; offset += 12) {
    const batch = specs.slice(offset, offset + 12),
      code = nativeMixedTextMeasureCode({
        tenantId,
        pageId,
        jobId,
        specs: batch
      }),
      stage = 'textfit-' + jobId.slice(0, 8) + '-' + round + '-' + offset,
      result = await perform(
        directory,
        stage,
        {
          tool: 'use_figma',
          args: {
            fileKey,
            sessionId,
            code,
            skillNames: 'figma-use,figma-generate-design',
            description:
              'Measure actual brand-font text ink before construction'
          }
        },
        { fileKey, code }
      ),
      native = resultObject(result.provider),
      images = inlineAssets(result.provider)
    if (result.execution.costUsd !== 0) throw Error('unexpected_model_usage')
    if (
      !native.temporaryNodesRemoved ||
      native.measurements.length !== batch.length ||
      images.length !== batch.length
    )
      throw Error('clone_native_text_measurement_incomplete')
    for (const [i, s] of batch.entries()) {
      const m = native.measurements[i],
        image = images[i]
      if (m.id !== s.id || m.sectionIndex !== s.sectionIndex)
        throw Error('clone_native_text_receipt_mismatch')
      const { data, info } = await sharp(image.bytes)
        .flatten({ background: '#ffffff' })
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true })
      let left = info.width,
        top = info.height,
        right = -1,
        bottom = -1
      for (let y = 0; y < info.height; y++)
        for (let x = 0; x < info.width; x++) {
          const at = (y * info.width + x) * info.channels
          if (Math.min(data[at], data[at + 1], data[at + 2]) < 150) {
            left = Math.min(left, x)
            right = Math.max(right, x)
            top = Math.min(top, y)
            bottom = Math.max(bottom, y)
          }
        }
      if (right < left || bottom < top)
        throw Error('clone_native_text_has_no_ink')
      const ink = {
          x: left,
          y: top,
          width: right - left + 1,
          height: bottom - top + 1
        },
        lineCount = Math.max(
          s.text.split('\n').length,
          Math.round(m.height / m.lineHeight)
        ),
        tolerance = s.role === 'body' ? 1 : 0,
        fits =
          ink.width <= s.box.width + 1 &&
          ink.height <= s.box.height + 1 &&
          Math.abs(lineCount - s.referenceLines) <= tolerance &&
          (s.align !== 'center' || ink.width >= s.box.width * 0.8),
        receipt = nativeInkFitSchema.parse({
          id: s.id,
          sectionIndex: s.sectionIndex,
          textDigest: m.textDigest,
          fontDigest: m.fontDigest,
          screenshotDigest: createHash('sha256')
            .update(image.bytes)
            .digest('hex'),
          box: s.box,
          ink,
          offset: { x: ink.x - m.nodeX, y: ink.y - m.nodeY },
          frame: { width: m.width, height: m.height },
          lineCount,
          fits,
          reason: fits
            ? 'Actual native glyph ink fits the measured reference box'
            : 'Actual native glyph size, line count or centred line width differs from the reference'
        })
      receipts.push(receipt)
    }
    await atomicJson(cachePath, {
      fingerprint,
      offset: Math.min(specs.length, offset + 12),
      receipts
    })
    await unlink(join(directory, stage + '.intent.json'))
  }
  return receipts
}
