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
/** Keep word-level boxes so mixed styles can be analysed without inventing run geometry. */
export function detailedTextFromTsv(tsv, sectionId) {
  const groups = new Map()
  for (const row of tsv.split('\n').slice(1)) {
    const f = row.split('\t')
    if (f[0] !== '5' || f.length < 12) continue
    const text = f.slice(11).join('\t').trim(),
      [x, y, width, height, confidence] = f.slice(6, 11).map(Number)
    if (
      !text ||
      ![x, y, width, height, confidence].every(Number.isFinite) ||
      x < 0 ||
      y < 0 ||
      width <= 0 ||
      height <= 0
    )
      continue
    const key = f.slice(1, 5).join('-'),
      words = groups.get(key) ?? []
    words.push({
      id: sectionId + ':word:' + f.slice(1, 6).join('-'),
      box: { x, y, width, height },
      text,
      confidence: Math.max(0, Math.min(1, confidence / 100))
    })
    groups.set(key, words)
  }
  return [...groups].map(([key, words]) => {
    const x = Math.min(...words.map((w) => w.box.x)),
      y = Math.min(...words.map((w) => w.box.y))
    return {
      id: sectionId + ':text:' + key,
      box: {
        x,
        y,
        width: Math.max(...words.map((w) => w.box.x + w.box.width)) - x,
        height: Math.max(...words.map((w) => w.box.y + w.box.height)) - y
      },
      text: words.map((w) => w.text).join(' '),
      confidence: Math.min(...words.map((w) => w.confidence)),
      words
    }
  })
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
  // Tesseract workers process one request at a time, including parallel section callers.
  let pending = Promise.resolve()
  let closed = false
  const recognise = (bytes, mode = PSM.AUTO, invert = false) => {
    if (closed) return Promise.reject(Error('clone_ocr_closed'))
    const run = pending.then(async () => {
      if (!Buffer.isBuffer(bytes) || bytes.length > 16000000)
        throw Error('clone_ocr_input_limit')
      const source = sharp(bytes, { limitInputPixels: 8000000 }),
        metadata = await source.metadata()
      if (
        !metadata.width ||
        !metadata.height ||
        metadata.width > 2000 ||
        metadata.height > 4096
      )
        throw Error('clone_ocr_region_limit')
      await worker.setParameters({ tessedit_pageseg_mode: mode })
      const result = await worker.recognize(
        await (invert ? source.greyscale().negate().normalise() : source)
          .png()
          .toBuffer(),
        {},
        { tsv: true }
      )
      if (typeof result.data.tsv !== 'string')
        throw Error('clone_ocr_output_missing')
      return result.data.tsv
    })
    pending = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }
  return {
    async measure(sectionId, bytes, slot) {
      return measuredTextFromTsv(await recognise(bytes), sectionId, slot)
    },
    async measureDetailed(sectionId, bytes, options = {}) {
      const metadata = await sharp(bytes, {
        limitInputPixels: 8000000
      }).metadata()
      if (!metadata.width || !metadata.height)
        throw Error('clone_ocr_region_limit')
      const scale = Math.max(
          1,
          Math.min(
            3,
            Math.floor(2000 / metadata.width),
            Math.floor(4096 / metadata.height)
          )
        ),
        input =
          scale > 1
            ? await sharp(bytes)
                .resize(metadata.width * scale, metadata.height * scale)
                .png()
                .toBuffer()
            : bytes,
        unscale = (box) => ({
          x: box.x / scale,
          y: box.y / scale,
          width: box.width / scale,
          height: box.height / scale
        }),
        passes = []
      for (const [mode, invert] of [
        [options.singleLine ? PSM.SINGLE_LINE : PSM.AUTO, false],
        [PSM.SPARSE_TEXT, false],
        [PSM.SPARSE_TEXT, true]
      ])
        passes.push(
          detailedTextFromTsv(
            await recognise(input, mode, invert),
            sectionId + ':' + passes.length
          ).map((line) => ({
            ...line,
            box: unscale(line.box),
            words: line.words.map((word) => ({
              ...word,
              box: unscale(word.box)
            }))
          }))
        )
      const lines = []
      const iou = (a, b) => {
        const intersection =
          Math.max(
            0,
            Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
          ) *
          Math.max(
            0,
            Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
          )
        return (
          intersection /
          (a.width * a.height + b.width * b.height - intersection)
        )
      }
      for (const line of passes
        .flat()
        .sort((a, b) => b.confidence - a.confidence)) {
        if (line.confidence < 0.3) continue
        if (lines.some((existing) => iou(existing.box, line.box) > 0.6))
          continue
        const words = line.words.filter(
          (word) =>
            !lines.some((existing) =>
              existing.words.some((other) => iou(word.box, other.box) > 0.45)
            )
        )
        if (!words.length) continue
        const x = Math.min(...words.map((w) => w.box.x)),
          y = Math.min(...words.map((w) => w.box.y))
        lines.push({
          ...line,
          words,
          text: words.map((w) => w.text).join(' '),
          box: {
            x,
            y,
            width: Math.max(...words.map((w) => w.box.x + w.box.width)) - x,
            height: Math.max(...words.map((w) => w.box.y + w.box.height)) - y
          },
          confidence: Math.min(...words.map((w) => w.confidence))
        })
      }
      return lines.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)
    },
    close: async () => {
      closed = true
      await pending
      return worker.terminate()
    }
  }
}
