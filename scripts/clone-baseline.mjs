import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'
import { blueprintSchema } from '../features/email/design-engine/blueprint.ts'
import {
  referenceRegions,
  sliceReference,
  sliceNativeRender,
  compareSectionImages
} from '../features/figma-design/clone-images.ts'
import {
  imageDigest,
  cloneEngineVersion
} from '../features/figma-design/clone-quality.ts'

/** Private baseline artifacts only. No provider call, purchase, account mutation or email send. */
export async function cloneBaseline({
  blueprint,
  reference,
  rendered,
  directory
}) {
  const bp = blueprintSchema.parse(blueprint)
  const plan = referenceRegions(bp)
  const metadata = await Promise.all(
    [reference, rendered].map((bytes) =>
      sharp(bytes, { limitInputPixels: 32000000 }).metadata()
    )
  )
  const heights = metadata.map((m) =>
    Math.round((m.height * plan.width) / m.width)
  )
  const report = {
    version: cloneEngineVersion,
    status: 'unverified',
    expectedWidth: plan.width,
    measuredHeight: plan.height,
    referenceHeight: heights[0],
    renderHeight: heights[1],
    referenceDigest: imageDigest(reference),
    renderDigest: imageDigest(rendered),
    reasons: [],
    sections: []
  }
  await mkdir(directory, { recursive: true, mode: 0o700 })
  if (
    Math.abs(heights[0] - plan.height) > 2 ||
    Math.abs(heights[1] - plan.height) > 2
  ) {
    report.status = 'blocked'
    report.reasons.push(
      'The reference screenshot, measured blueprint and native render must use the same geometry. No resizing was used to hide a missing region.'
    )
  } else {
    const original = await sliceReference(reference, bp)
    const native = await sliceNativeRender(rendered, bp)
    for (let index = 0; index < original.length; index++) {
      const source = original[index],
        target = native[index]
      const compared = await compareSectionImages({
        reference: source.png,
        rendered: target.png,
        width: plan.width,
        masks: []
      })
      await writeFile(
        join(directory, source.sectionId + '.pair.png'),
        compared.sideBySide,
        { mode: 0o600 }
      )
      await writeFile(
        join(directory, source.sectionId + '.diff.png'),
        compared.heatmap,
        { mode: 0o600 }
      )
      report.sections.push({
        sectionId: source.sectionId,
        unmaskedSsim: compared.maskedSsim,
        referenceDigest: compared.referenceDigest,
        renderDigest: compared.renderDigest
      })
    }
    // Unmasked image differences include brand substitutions. Never call this a likeness pass.
    report.reasons.push(
      'Diagnostic pixel baseline only. Measured element matching, approved product-only masks, text fit and independent native visual review are still required for readiness.'
    )
  }
  const width = plan.width,
    height = Math.max(...heights)
  const scaled = await Promise.all(
    [reference, rendered].map((bytes) =>
      sharp(bytes, { limitInputPixels: 32000000 })
        .resize({ width })
        .png()
        .toBuffer()
    )
  )
  const pair = await sharp({
    create: { width: width * 2, height, channels: 3, background: '#eeeeee' }
  })
    .composite(
      scaled.map((input, index) => ({ input, left: index * width, top: 0 }))
    )
    .png()
    .toBuffer()
  await writeFile(join(directory, 'full-comparison.png'), pair, { mode: 0o600 })
  await writeFile(
    join(directory, 'baseline.json'),
    JSON.stringify(report, null, 2) + '\n',
    { mode: 0o600 }
  )
  return report
}
if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  const [blueprintPath, referencePath, renderPath, outputPath] =
    process.argv.slice(2)
  if (!blueprintPath || !referencePath || !renderPath || !outputPath)
    throw Error(
      'Usage: node --import ./scripts/ts-register.mjs scripts/clone-baseline.mjs <blueprint.json> <reference.png> <native.png> <private-output-directory>'
    )
  const [blueprint, reference, rendered] = await Promise.all([
    readFile(blueprintPath, 'utf8').then(JSON.parse),
    readFile(referencePath),
    readFile(renderPath)
  ])
  const report = await cloneBaseline({
    blueprint,
    reference,
    rendered,
    directory: resolve(outputPath)
  })
  console.log(
    JSON.stringify({
      status: report.status,
      sections: report.sections.length,
      measuredHeight: report.measuredHeight,
      referenceHeight: report.referenceHeight,
      renderHeight: report.renderHeight
    })
  )
}
