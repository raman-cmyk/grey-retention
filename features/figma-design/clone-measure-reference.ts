import sharp from 'sharp'
import {
  blueprintSchema,
  type Blueprint
} from '@/features/email/design-engine/blueprint'
import { absorbCloneTextArtifacts } from './clone-text-artifacts'
import { referenceRegions } from './clone-images'
import { imageDigest, type CloneBox } from './clone-quality'
import {
  detectCloneSection,
  type CloneOcrLine,
  type DetectedCloneSection
} from './clone-detection'

export type MeasuredReferenceSection = {
  index: number
  id: string
  box: CloneBox
  png: Buffer
  measurement: DetectedCloneSection
}
/** Verify a saved measurement bundle against current GROS pixels before any metered call. */
export async function verifyMeasuredReference(
  source: Buffer,
  rawBlueprint: Blueprint,
  sections: MeasuredReferenceSection[]
) {
  const plan = referenceRegions(blueprintSchema.parse(rawBlueprint)),
    metadata = await sharp(source, { limitInputPixels: 32000000 }).metadata()
  if (
    metadata.width !== plan.width ||
    !metadata.height ||
    metadata.height < plan.height
  )
    throw Error('clone_measurement_source_geometry')
  const regions = [...plan.regions]
  if (metadata.height > plan.height)
    regions.push({
      sectionId: 'unmapped-tail',
      box: {
        x: 0,
        y: plan.height,
        width: plan.width,
        height: metadata.height - plan.height
      }
    })
  if (regions.length !== sections.length)
    throw Error('clone_measurement_region_coverage')
  const png = await sharp(source)
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .png()
    .toBuffer()
  for (const [index, region] of regions.entries()) {
    const s = sections[index]
    if (
      s.id !== region.sectionId ||
      s.index !== index ||
      ['x', 'y', 'width', 'height'].some(
        (k) => s.box[k as keyof CloneBox] !== region.box[k as keyof CloneBox]
      )
    )
      throw Error('clone_measurement_region_changed')
    if (s.measurement.source_digest !== imageDigest(s.png))
      throw Error('clone_measurement_crop_digest')
    const cropWidth = plan.width,
      cropHeight =
        Math.round(region.box.y + region.box.height) - Math.round(region.box.y),
      claimedMetadata = await sharp(s.png).metadata()
    if (
      claimedMetadata.width !== cropWidth ||
      claimedMetadata.height !== cropHeight ||
      s.measurement.width !== cropWidth ||
      s.measurement.height !== cropHeight ||
      s.measurement.section_id !== s.id
    )
      throw Error('clone_measurement_crop_geometry')
    const actual = await sharp(png)
      .extract({
        left: 0,
        top: Math.round(region.box.y),
        width: plan.width,
        height:
          Math.round(region.box.y + region.box.height) -
          Math.round(region.box.y)
      })
      .raw()
      .toBuffer()
    const claimed = await sharp(s.png)
      .flatten({ background: '#ffffff' })
      .removeAlpha()
      .raw()
      .toBuffer()
    if (imageDigest(actual) !== imageDigest(claimed))
      throw Error('clone_measurement_crop_not_from_source')
  }
  return {
    sourceDigest: imageDigest(source),
    geometryCertified: metadata.height === plan.height
  }
}
/** Diagnostic C1 preserves every source pixel, including a stored map's unmapped remainder. */
export async function measureCloneReference(
  input: { source: Buffer; blueprint: Blueprint },
  ports: {
    ocr: (sectionId: string, png: Buffer) => Promise<CloneOcrLine[]>
    save?: (section: MeasuredReferenceSection) => Promise<void>
  }
) {
  const blueprint = blueprintSchema.parse(input.blueprint),
    plan = referenceRegions(blueprint)
  const meta = await sharp(input.source, {
    limitInputPixels: 32000000
  }).metadata()
  if (
    !meta.width ||
    !meta.height ||
    meta.width !== plan.width ||
    meta.height > 20000
  )
    throw Error('clone_source_requires_native_reference_width')
  const source = await sharp(input.source)
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .png()
    .toBuffer()
  const warnings: string[] = [],
    regions = [...plan.regions]
  if (meta.height < plan.height)
    throw Error('clone_source_is_shorter_than_stored_map')
  if (meta.height > plan.height) {
    warnings.push(
      `Stored map is ${meta.height - plan.height}px shorter than the actual source. Unmapped pixels are included separately; canonical geometry is not certified.`
    )
    regions.push({
      sectionId: 'unmapped-tail',
      box: {
        x: 0,
        y: plan.height,
        width: plan.width,
        height: meta.height - plan.height
      }
    })
  }
  const sections: MeasuredReferenceSection[] = []
  for (const [index, region] of regions.entries()) {
    const top = Math.round(region.box.y),
      bottom = Math.round(region.box.y + region.box.height)
    if (bottom - top > 4096)
      throw Error('clone_measurement_requires_section_subdivision')
    const png = await sharp(source)
      .extract({ left: 0, top, width: plan.width, height: bottom - top })
      .png()
      .toBuffer()
    const initialOcr = await ports.ocr(region.sectionId, png)
    let measurement = await detectCloneSection(
      region.sectionId,
      png,
      initialOcr
    )
    const refined = [...initialOcr]
    const candidates = measurement.elements
      .filter(
        (e) =>
          e.provenance === 'colour-region' &&
          e.kind_guess === 'shape' &&
          e.bbox.width >= 100 &&
          e.bbox.height >= 18 &&
          e.bbox.height <= 140 &&
          e.bbox.width > e.bbox.height * 2 &&
          e.bbox.width * e.bbox.height < plan.width * (bottom - top) * 0.8 &&
          (e.rotation_deg === null || Math.abs(e.rotation_deg) < 2)
      )
      .filter(
        (e) =>
          !initialOcr.some((line) =>
            line.words.some(
              (w) =>
                w.box.x + w.box.width / 2 >= e.bbox.x &&
                w.box.x + w.box.width / 2 <= e.bbox.x + e.bbox.width &&
                w.box.y + w.box.height / 2 >= e.bbox.y &&
                w.box.y + w.box.height / 2 <= e.bbox.y + e.bbox.height
            )
          )
      )
      .slice(0, 8)
    for (const [index, candidate] of candidates.entries()) {
      const b = candidate.bbox,
        left = Math.floor(b.x),
        top = Math.floor(b.y),
        width = Math.min(plan.width - left, Math.ceil(b.width)),
        height = Math.min(
          bottom - Math.round(region.box.y) - top,
          Math.ceil(b.height)
        )
      if (width < 1 || height < 1) continue
      const local = await ports.ocr(
        region.sectionId + ':roi:' + index,
        await sharp(png).extract({ left, top, width, height }).png().toBuffer()
      )
      for (const line of local)
        refined.push({
          ...line,
          box: { ...line.box, x: line.box.x + left, y: line.box.y + top },
          words: line.words.map((w) => ({
            ...w,
            box: { ...w.box, x: w.box.x + left, y: w.box.y + top }
          }))
        })
    }
    if (refined.length !== initialOcr.length)
      measurement = await detectCloneSection(region.sectionId, png, refined)
    measurement = await absorbCloneTextArtifacts(png, measurement)
    const section = {
      index,
      id: region.sectionId,
      box: region.box,
      png,
      measurement
    }
    sections.push(section)
    await ports.save?.(section)
  }
  return {
    sourceDigest: imageDigest(input.source),
    width: plan.width,
    height: meta.height,
    storedHeight: plan.height,
    warnings,
    sections,
    geometryCertified: !warnings.length
  }
}
const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!
  )
/** Geometry paths/boxes sit over the real crop; labels never introduce new coordinates. */
export function measurementOverlay(
  section: MeasuredReferenceSection,
  analysis?: {
    elements: {
      id: string
      role: string
      text?: {
        runs: {
          text: string
          font_category: string
          weight: number
          italic: boolean
          word_ids: string[]
        }[]
      } | null
    }[]
  }
) {
  const m = section.measurement,
    colours = {
      text: '#dc2626',
      image: '#16a34a',
      shape: '#2563eb',
      line: '#a21caf'
    }
  const elements = m.elements
    .map((e) => {
      const label =
        analysis?.elements.find((a) => a.id === e.id)?.role ?? e.kind_guess
      return `<g><rect x="${e.bbox.x}" y="${e.bbox.y}" width="${e.bbox.width}" height="${e.bbox.height}" fill="none" stroke="${colours[e.kind_guess]}" stroke-width="1"/><title>${escape(e.id + ' / ' + label + ' / ' + e.ocr_text)}</title><text x="${e.bbox.x}" y="${Math.max(10, e.bbox.y)}" font-family="Arial" font-size="8" fill="${colours[e.kind_guess]}">${escape(e.id.split(':').slice(-2).join(':') + ' ' + label)}</text></g>`
    })
    .join('')
  const paths = m.shapes
    .filter((s) => s.path)
    .map(
      (s) =>
        `<path d="${escape(s.path!)}" fill="none" stroke="#f59e0b" stroke-width="1.5"><title>${escape(s.id)} · ${s.rotation_deg ?? 'unknown'}°</title></path>`
    )
    .join('')
  const words = m.elements
    .flatMap((e) =>
      e.words.map(
        (w) =>
          `<rect x="${w.box.x}" y="${w.box.y}" width="${w.box.width}" height="${w.box.height}" fill="none" stroke="#f43f5e" stroke-dasharray="2 2"><title>${escape(w.text)} · ink ${w.ink_colour} · density ${w.ink_density.toFixed(3)}</title></rect>`
      )
    )
    .join('')
  const runs = (analysis?.elements ?? [])
    .flatMap((e) =>
      (e.text?.runs ?? []).map((run, index) => {
        const measured =
          m.elements
            .find((source) => source.id === e.id)
            ?.words.filter((w) => run.word_ids.includes(w.id)) ?? []
        if (!measured.length) return ''
        const x = Math.min(...measured.map((w) => w.box.x)),
          y = Math.max(...measured.map((w) => w.box.y + w.box.height)),
          right = Math.max(...measured.map((w) => w.box.x + w.box.width))
        return `<path d="M${x} ${Math.min(m.height, y + 2 + index)} H${right}" stroke="#0891b2" stroke-width="2"><title>${escape(run.text + ' · ' + run.font_category + ' ' + run.weight + (run.italic ? ' italic' : ''))}</title></path>`
      })
    )
    .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${m.width}" height="${m.height}" viewBox="0 0 ${m.width} ${m.height}"><image href="data:image/png;base64,${section.png.toString('base64')}" width="${m.width}" height="${m.height}"/>${paths}${elements}${words}${runs}</svg>`
}
