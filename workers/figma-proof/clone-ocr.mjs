import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { createWorker, PSM } from 'tesseract.js'
import sharp from 'sharp'
const require = createRequire(import.meta.url)

/** Source numbers come from OCR, never the creative model. Low confidence stays explicit. */
export function measuredTextFromTsv(tsv, sectionId, slot) {
  const groups = new Map()
  for (const line of tsv.split('\n').slice(1)) {
    const fields = line.split('\t')
    if (
      fields[0] !== '5' ||
      fields.length < 12 ||
      !fields.slice(11).join('\t').trim()
    )
      continue
    const [left, top, width, height, confidence] = fields
      .slice(6, 11)
      .map(Number)
    if (
      ![left, top, width, height, confidence].every(Number.isFinite) ||
      width <= 0 ||
      height <= 0
    )
      continue
    const id = fields.slice(1, 5).join('-')
    const group = groups.get(id) ?? {
      left,
      top,
      right: left + width,
      bottom: top + height,
      confidence,
      words: []
    }
    group.left = Math.min(group.left, left)
    group.top = Math.min(group.top, top)
    group.right = Math.max(group.right, left + width)
    group.bottom = Math.max(group.bottom, top + height)
    group.confidence = Math.min(group.confidence, confidence)
    group.words.push(fields.slice(11).join('\t'))
    groups.set(id, group)
  }
  return [...groups.entries()].map(([id, group]) => ({
    id: sectionId + ':text:' + id,
    path: slot.path,
    box: {
      x: group.left - slot.x,
      y: group.top - slot.y,
      width: group.right - group.left,
      height: group.bottom - group.top
    },
    kind: 'text',
    text: group.words.join(' '),
    confidence: Math.max(0, Math.min(1, group.confidence / 100)),
    rotation: 0,
    // Cap-height estimate is labelled as such; actual brand-font fit is measured separately in Figma.
    fontSize: Math.round((group.bottom - group.top) / 0.72),
    cornerRadius: null,
    colour: null
  }))
}
/** Local pinned language data: private reference pixels never leave the worker for OCR. */
export async function referenceTextDetector() {
  const language = dirname(
    require.resolve('@tesseract.js-data/eng/package.json')
  )
  const worker = await createWorker('eng', 1, {
    langPath: join(language, '4.0.0_best_int'),
    gzip: true,
    cacheMethod: 'none',
    logger: () => {}
  })
  await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO })
  return {
    async measure(sectionId, bytes, slot) {
      if (!Buffer.isBuffer(bytes) || bytes.length > 16000000)
        throw Error('clone_ocr_input_limit')
      const image = sharp(bytes, { limitInputPixels: 8000000 })
      const metadata = await image.metadata()
      if (
        !metadata.width ||
        !metadata.height ||
        metadata.width > 2000 ||
        metadata.height > 4096
      )
        throw Error('clone_ocr_region_limit')
      const png = await image.png().toBuffer()
      const result = await worker.recognize(png, {}, { tsv: true })
      if (typeof result.data.tsv !== 'string')
        throw Error('clone_ocr_output_missing')
      return measuredTextFromTsv(result.data.tsv, sectionId, slot)
    },
    close: () => worker.terminate()
  }
}
