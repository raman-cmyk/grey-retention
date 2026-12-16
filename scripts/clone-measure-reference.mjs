import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { referenceTextDetector } from '../workers/figma-proof/clone-ocr.mjs'
import {
  measureCloneReference,
  measurementOverlay
} from '../features/figma-design/clone-measure-reference.ts'

const save = (path, data) =>
  writeFile(
    path,
    typeof data === 'string' || Buffer.isBuffer(data)
      ? data
      : JSON.stringify(data, null, 2) + '\n',
    { mode: 0o600 }
  )
const escape = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]
  )
export async function runReferenceMeasurements(
  snapshotPath,
  directory,
  { ocr: givenOcr, log = () => {} } = {}
) {
  const raw = JSON.parse(await readFile(snapshotPath, 'utf8')),
    job = raw.job ?? raw
  if (
    job.request?.intent !== 'exact-clone' ||
    !job.request.referenceImage?.base64 ||
    !job.request.swap?.source
  )
    throw Error('A real saved GROS exact-clone source packet is required')
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const ocr = givenOcr ?? (await referenceTextDetector())
  let report
  try {
    report = await measureCloneReference(
      {
        source: Buffer.from(job.request.referenceImage.base64, 'base64'),
        blueprint: job.request.swap.source
      },
      {
        ocr: (id, png) =>
          ocr.measureDetailed(id, png, { singleLine: id.includes(':roi:') }),
        save: async (section) => {
          await Promise.all([
            save(join(directory, section.id + '.png'), section.png),
            save(join(directory, section.id + '.json'), {
              index: section.index,
              id: section.id,
              box: section.box,
              measurement: section.measurement
            }),
            save(
              join(directory, section.id + '.overlay.svg'),
              measurementOverlay(section)
            )
          ])
          log({
            section: section.id,
            text: section.measurement.elements.filter(
              (e) => e.kind_guess === 'text'
            ).length,
            elements: section.measurement.elements.length,
            paths: section.measurement.shapes.filter((s) => s.path).length
          })
        }
      }
    )
  } finally {
    if (!givenOcr) await ocr.close()
  }
  const summary = {
    sourceDigest: report.sourceDigest,
    width: report.width,
    height: report.height,
    storedHeight: report.storedHeight,
    geometryCertified: report.geometryCertified,
    coverageCertified: false,
    warnings: report.warnings,
    sections: report.sections.map((s) => ({
      id: s.id,
      index: s.index,
      box: s.box,
      elements: s.measurement.elements.length,
      words: s.measurement.elements.reduce((n, e) => n + e.words.length, 0),
      paths: s.measurement.shapes.filter((p) => p.path).length,
      gradients: s.measurement.shapes.filter((p) => p.gradient).length,
      warnings: s.measurement.warnings
    }))
  }
  await save(join(directory, 'measurement-summary.json'), summary)
  const html =
    '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src \'self\' data:; style-src \'unsafe-inline\'"><title>Reference measurement debug</title><style>body{font:15px/1.5 system-ui;margin:32px;max-width:1500px}img{max-width:100%;height:auto}section{margin:40px 0}pre{white-space:pre-wrap}table{border-collapse:collapse}td,th{padding:8px;border:1px solid #bbb}a{color:#185bb5}</style></head><body><h1>GROS reference · C2/C7 measurements</h1><p>Code measurements, not an accepted clone. Red: text/words; green: image candidates; blue: colour regions; purple: strokes; orange: traced contours. Hover the SVG or inspect JSON for IDs and confidence. Semantic roles await the independent Gemini Analyst.</p><p>Actual source: ' +
    summary.width +
    ' × ' +
    summary.height +
    '; saved map height: ' +
    summary.storedHeight +
    '.</p><pre>' +
    escape(summary.warnings.join('\n')) +
    '</pre><table><tr><th>Region</th><th>Elements</th><th>OCR words</th><th>Paths</th><th>Gradients</th></tr>' +
    summary.sections
      .map(
        (s) =>
          '<tr><td><a href="#' +
          s.id +
          '">' +
          s.id +
          '</a></td><td>' +
          s.elements +
          '</td><td>' +
          s.words +
          '</td><td>' +
          s.paths +
          '</td><td>' +
          s.gradients +
          '</td></tr>'
      )
      .join('') +
    '</table>' +
    summary.sections
      .map(
        (s) =>
          '<section id="' +
          s.id +
          '"><h2>' +
          s.id +
          '</h2><p><a href="' +
          s.id +
          '.json">Measured JSON</a> · <a href="' +
          s.id +
          '.overlay.svg">Full overlay</a></p><img loading="lazy" src="' +
          s.id +
          '.overlay.svg" alt="Measured boxes, words and paths over actual ' +
          s.id +
          ' crop"><pre>' +
          escape(s.warnings.join('\n')) +
          '</pre></section>'
      )
      .join('') +
    '</body></html>'
  await save(join(directory, 'index.html'), html)
  return summary
}
if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  const [snapshotPath, directory] = process.argv.slice(2)
  if (!snapshotPath || !directory)
    throw Error(
      'Usage: node --import ./scripts/ts-register.mjs scripts/clone-measure-reference.mjs <private-gros-snapshot.json> <private-output>'
    )
  const result = await runReferenceMeasurements(
    resolve(snapshotPath),
    resolve(directory),
    { log: (value) => console.log(JSON.stringify(value)) }
  )
  console.log(
    JSON.stringify({
      sections: result.sections.length,
      geometryCertified: result.geometryCertified,
      coverageCertified: false
    })
  )
}
