import 'server-only'
import sharp from 'sharp'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { createImageFetcher } from '@/features/competitors/inbox/image-fetch'
import type { FigmaJob } from './jobs'
import { CloneStageStore } from './clone-stage-store'
import { nativeCloneProofSchema } from './clone-native-proof'
import { nativeCloneEvidenceSchema } from './clone-native-evidence'
import { cloneGlyphEvidenceSchema } from './clone-glyph-evidence'
import { cloneFontInventorySchema } from './clone-font-inventory'
import { cloneNativeFontMatch } from './clone-native-font-match'
import { cloneGlyphVisibility } from './clone-glyph-visibility'
import {
  sectionMetricsSchema,
  imageDigest,
  type CloneBox
} from './clone-quality'
import { originalFor, latestCloneMeasurements } from './clone-runtime-source'
import { sliceReference, compareSectionImages } from './clone-images'
import { measuredMappingSchema } from './clone-plan-schema'
import { inspectedAssetsSchema } from './clone-inspected-assets'
import { cloneObjectMasksSchema } from './clone-object-segmenter'
import { measureCloneObjectMasks } from './clone-object-masks'
import {
  orientedCloneSubject,
  placeCloneImage,
  placedCloneAlphaBox
} from './clone-image-placement'
import { cloneAssetMetadata } from './clone-asset-metadata'
import {
  clonePerceptualHash,
  clonePerceptualSimilarity
} from './clone-perceptual-hash'
import { clonePathEdgeDistance } from './clone-edge-distance'
import {
  cloneNativePaintOrder,
  cloneNativeGradientMatches
} from './clone-native-structure'
import { preparedCloneSourceSchema } from './clone-source-runtime'
import { cloneAssetRecheckSchema } from './clone-asset-recheck'
import type { ClonePipelineProblem } from './clone-plan-checks'
export async function readClonePrivateImage(
  db: SupabaseClient<Database>,
  job: FigmaJob,
  path: string,
  digest: string
) {
  if (!path.startsWith(job.tenant_id + '/' + job.id + '/'))
    throw Error('clone_evidence_path_owner_mismatch')
  const result = await db.storage.from('figma-designs').download(path)
  if (result.error || !result.data)
    throw Error('clone_native_evidence_unavailable')
  const bytes = Buffer.from(await result.data.arrayBuffer())
  if (bytes.length > 1800000 || imageDigest(bytes) !== digest)
    throw Error('clone_native_evidence_digest_mismatch')
  return bytes
}
const union = (boxes: CloneBox[]): CloneBox | null => {
  if (!boxes.length) return null
  const x = Math.min(...boxes.map((b) => b.x)),
    y = Math.min(...boxes.map((b) => b.y))
  return {
    x,
    y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - y
  }
}
/** C5/G4/G5/G6/G7/G8 evidence is computed from saved native pixels, actual readback, and hashed C3/C4 receipts. */
export async function measureNativeCloneSection(
  db: SupabaseClient<Database>,
  job: FigmaJob,
  store: CloneStageStore,
  input: {
    round: number
    mapRound: number
    copyRound: number
    sectionId: string
  }
) {
  const evidence = await store.read(
      'native-evidence:' + input.round,
      nativeCloneEvidenceSchema
    ),
    proof = await store.read(
      'native-proof:' +
        input.mapRound +
        ':' +
        input.copyRound +
        ':' +
        input.sectionId,
      nativeCloneProofSchema
    ),
    mapping = await store.read('map:' + input.mapRound, measuredMappingSchema),
    fonts = await store.read('font-inventory', cloneFontInventorySchema),
    inspected = await store.read('asset-inspection', inspectedAssetsSchema),
    sourceVersion = await latestCloneMeasurements(store),
    prepared = await store.read(
      'source-ready:' + input.sectionId + sourceVersion.suffix,
      preparedCloneSourceSchema
    ),
    rechecked = await store.latest('asset-rechecks', cloneAssetRecheckSchema),
    source = originalFor(job),
    regions = await sliceReference(source.source, source.blueprint),
    region = regions.find((s) => s.sectionId === input.sectionId),
    native = evidence.readback?.find((s) => s.index === proof.index),
    problems: ClonePipelineProblem[] = []
  if (
    !region ||
    region.digest !== proof.sourceDigest ||
    evidence.sourceDigest !== imageDigest(source.source) ||
    !native
  )
    throw Error('clone_native_metrics_source_mismatch')
  const fail = (
    gate: string,
    ids: string[],
    reason: string,
    step: ClonePipelineProblem['step'] = 'DESIGNER'
  ) =>
    problems.push({
      gate,
      sectionIndex: proof.index,
      elementIds: ids,
      reason,
      step
    })
  if (
    evidence.readback!.length !== regions.length ||
    native.width !== proof.box.width ||
    native.height !== proof.box.height ||
    native.x !== proof.box.x ||
    native.y !== proof.box.y
  )
    fail(
      'G8',
      [],
      'Saved native section order, position or dimensions differ from the measured source'
    )
  if (!cloneNativePaintOrder(proof, native))
    fail(
      'G8',
      [],
      'Actual native paint order differs from the measured reference'
    )
  for (const e of proof.elements) {
    const expected = e.shapeIds.flatMap((id) => {
        const g = prepared.measurement.shapes.find((s) => s.id === id)?.gradient
        if (!g) return []
        return [
          {
            ...g,
            stops: g.stops.map((stop) => ({
              ...stop,
              colour:
                mapping.colour_map.find(
                  (m) =>
                    m.reference_hex.toLowerCase() ===
                      stop.colour.toLowerCase() &&
                    m.section_index === proof.index
                )?.brand_hex ??
                mapping.colour_map.find(
                  (m) =>
                    m.reference_hex.toLowerCase() ===
                      stop.colour.toLowerCase() && m.section_index === null
                )?.brand_hex ??
                ''
            }))
          }
        ]
      }),
      actual = native.nodes
        .filter((n) => (n.logicalElementId ?? n.elementId) === e.id)
        .flatMap((n) => n.gradients)
    if (
      expected.some(
        (g) => !actual.some((a) => cloneNativeGradientMatches(g, a))
      ) ||
      actual.some(
        (a) => !expected.some((g) => cloneNativeGradientMatches(g, a))
      )
    )
      fail(
        'G8',
        [e.id],
        'Saved gradient direction or mapped colour stops differ from the measured source'
      )
  }
  const full = await readClonePrivateImage(
      db,
      job,
      evidence.desktopPath,
      evidence.nativeDigest
    ),
    render = await sharp(full)
      .extract({
        left: Math.round(region.box.x),
        top: Math.round(region.box.y),
        width: Math.round(region.box.width),
        height: Math.round(region.box.height)
      })
      .png()
      .toBuffer(),
    masks = proof.elements
      .filter((e) =>
        [
          'product_cutout',
          'logo',
          'scene_artwork',
          'styled_product_tile',
          'lifestyle_photo'
        ].includes(e.role)
      )
      .map((e) => e.box)
      .concat(
        proof.elements
          .filter((e) => e.role === 'product_cutout')
          .flatMap((e) => {
            const slot = mapping.slots.find(
                (s) => s.section_index === proof.index && s.element_id === e.id
              ),
              url = slot?.asset_url,
              node = native.nodes.find(
                (n) => (n.logicalElementId ?? n.elementId) === e.id
              ),
              receipt = url ? evidence.assetReceipts?.[url] : null,
              metadata =
                rechecked?.find((a) => a.url === url && a.available)
                  ?.metadata ??
                inspected.flatMap((s) => s.assets).find((a) => a.url === url)
                  ?.metadata
            if (
              !metadata ||
              !receipt ||
              metadata.sourceDigest !== receipt.sourceDigest ||
              node?.type !== 'FRAME' ||
              !node.imageGeometry ||
              node.imageHashes.length !== 1 ||
              node.imageHashes[0] !== receipt.imageHash
            )
              return []
            const mask = placedCloneAlphaBox(
              metadata,
              {
                ...node.imageGeometry.box,
                x: node.box.x + node.imageGeometry.box.x,
                y: node.box.y + node.imageGeometry.box.y,
                rotation: node.imageGeometry.rotation
              },
              { width: proof.box.width, height: proof.box.height }
            )
            return mask ? [mask] : []
          })
      ),
    comparison = await compareSectionImages({
      reference: region.png,
      rendered: render,
      width: proof.box.width,
      masks
    }),
    matches = [],
    extra = native.nodes
      .filter(
        (n) =>
          !proof.elements.some(
            (e) => e.id === (n.logicalElementId ?? n.elementId)
          )
      )
      .map((n) => n.elementId)
  let textFitVerified = true,
    detectionComplete = !proof.plan.flags.length
  for (const e of proof.elements) {
    const nodes = native.nodes.filter(
        (n) => (n.logicalElementId ?? n.elementId) === e.id
      ),
      construction = proof.plan.layers.find(
        (l) => l.element_id === e.id
      )?.construction
    let rendered: CloneBox | null = null
    if (
      nodes.some((n) => !n.visible || n.opacity < 0.99 || n.flag) ||
      !nodes.length
    )
      detectionComplete = false
    if (construction === 'TEXT') {
      const boxes = []
      for (const spec of proof.specs.filter(
        (s) => (s.ownerId ?? s.id) === e.id
      )) {
        const node = nodes.find((n) => n.elementId === spec.id),
          fit = proof.fits.find((f) => f.id === spec.id)
        if (!node || !fit?.fits || !cloneNativeFontMatch(spec, node, fonts)) {
          textFitVerified = false
          fail(
            'G6',
            [e.id],
            'Actual native text, font style, size, spacing or decoration differs from its measured C4 receipt',
            'COPY_FITTER'
          )
          continue
        }
        const glyph = await store.read(
            'glyph:' + fit.screenshotDigest,
            cloneGlyphEvidenceSchema
          ),
          pixels = await readClonePrivateImage(
            db,
            job,
            glyph.path,
            glyph.digest
          ),
          visibility = await cloneGlyphVisibility({
            glyph: pixels,
            render,
            fit,
            node: {
              box: node.box,
              rotation: node.rotation,
              colours: spec.runs.map((r) => r.colour)
            }
          })
        if (visibility.share < 0.95 || !visibility.inkBox) {
          textFitVerified = false
          fail(
            'G5',
            [e.id],
            'Fewer than 95% of measured glyph pixels remain visible in the final native render',
            'COPY_FITTER'
          )
        }
        if (visibility.inkBox)
          boxes.push({
            ...visibility.inkBox,
            width:
              Math.abs(node.rotation) < 0.01
                ? node.box.width
                : visibility.inkBox.width
          })
      }
      rendered = union(boxes)
    } else if (nodes.length === 1)
      rendered =
        construction === 'MEASURED_PATHS'
          ? (nodes[0].contentBox ?? null)
          : nodes[0].box
    const referenceRadius =
      ['RECTANGLE', 'ELLIPSE'].includes(construction ?? '') &&
      e.cornerStyle === 'pill'
        ? Math.min(e.box.width, e.box.height) / 2
        : null
    matches.push({
      elementId: e.id,
      reference: e.box,
      rendered,
      referenceRadius,
      renderedRadius: nodes[0]?.radius ?? null
    })
    if (
      e.rotation !== null &&
      construction === 'TEXT' &&
      nodes.some((n) => Math.abs(n.rotation - e.rotation!) > 1)
    )
      fail(
        'G8',
        [e.id],
        'Saved text rotation differs from its measured source angle'
      )
  }
  const products = proof.elements.filter((e) => e.role === 'product_cutout')
  if (products.length) {
    let raw = null
    for (let n = 3; n >= 0; n--) {
      const value = await store.optional(
        'objects-refined:' + input.sectionId + (n ? ':' + n : ''),
        cloneObjectMasksSchema
      )
      if (value) {
        raw = value
        break
      }
    }
    if (!raw) throw Error('clone_native_metrics_masks_missing')
    const objects = await measureCloneObjectMasks(region.png, raw)
    if (objects.problems.length || objects.objects.length !== products.length)
      throw Error('clone_native_metrics_masks_unverified')
    const hosts = z.array(z.string()).parse(job.request.assetHosts),
      reader = createImageFetcher({
        protocols: ['https:'],
        ports: ['443'],
        allowHost: (h) => hosts.includes(h),
        types: /^image\/(png|jpeg|webp)\b/i,
        userAgent: 'node',
        accept: '*/*'
      }),
      hashes = new Map<string, string>()
    for (const e of products) {
      const slot = mapping.slots.find(
          (s) => s.section_index === proof.index && s.element_id === e.id
        ),
        url = slot?.asset_url,
        node = native.nodes.find(
          (n) => (n.logicalElementId ?? n.elementId) === e.id
        ),
        receipt = url ? evidence.assetReceipts?.[url] : null,
        inspection =
          rechecked?.find((a) => a.url === url && a.available)?.metadata ??
          inspected.flatMap((v) => v.assets).find((a) => a.url === url)
            ?.metadata,
        object = objects.objects.find(
          (o) => input.sectionId + ':' + o.id === e.id
        )
      if (
        !url ||
        !receipt ||
        !node?.imageGeometry ||
        !object ||
        !inspection?.sourceDigest ||
        receipt.sourceDigest !== inspection.sourceDigest ||
        node.imageHashes.length !== 1 ||
        node.imageHashes[0] !== receipt.imageHash
      ) {
        fail(
          'G4',
          [e.id],
          'Actual owned product image identity or placement is unverified'
        )
        continue
      }
      const fetched = await reader.fetch(url, {
        maxBytes: 8000000,
        timeoutMs: 15000
      })
      if (!fetched.ok || imageDigest(fetched.bytes) !== receipt.sourceDigest)
        throw Error('clone_asset_bytes_changed_since_inspection')
      const asset = await cloneAssetMetadata(Buffer.from(fetched.bytes)),
        expected = placeCloneImage(
          orientedCloneSubject(
            object.mask,
            proof.box.width,
            proof.box.height,
            object.rotation
          ),
          asset,
          object.coverage * object.box.width * object.box.height
        ),
        actual = node.imageGeometry
      if (
        node.imageFit !== 'FILL' ||
        Math.abs(actual.box.width / actual.box.height - asset.aspectRatio) >
          0.001 ||
        Math.abs(actual.box.x + node.box.x - expected.x) > 4 ||
        Math.abs(actual.box.y + node.box.y - expected.y) > 4 ||
        Math.abs(actual.box.width - expected.width) > 6 ||
        Math.abs(actual.box.height - expected.height) > 6 ||
        Math.abs(actual.rotation - expected.rotation) > 1
      )
        fail(
          'G4',
          [e.id],
          'Saved product alpha placement, scale or rotation differs from the measured source footprint'
        )
      hashes.set(e.id, await clonePerceptualHash(Buffer.from(fetched.bytes)))
    }
    const entries = [...hashes]
    for (let i = 0; i < entries.length; i++)
      for (let j = i + 1; j < entries.length; j++)
        if (clonePerceptualSimilarity(entries[i][1], entries[j][1]) >= 0.95)
          fail(
            'G7',
            [entries[i][0], entries[j][0]],
            'Product images are perceptually near duplicates',
            'SLOT_MAPPER'
          )
  }
  const paths = proof.elements
      .filter((e) =>
        [
          'curve_divider',
          'ribbon_banner',
          'connector_arrow',
          'gradient_band'
        ].includes(e.role)
      )
      .flatMap((e) => e.shapeIds),
    edgePaths = [...new Set(paths)].flatMap((id) => {
      const p = prepared.measurement.shapes.find((s) => s.id === id)?.path
      return p ? [p] : []
    }),
    edgeMaxDistance = await clonePathEdgeDistance({
      render,
      width: proof.box.width,
      height: proof.box.height,
      paths: edgePaths
    })
  if (problems.length) detectionComplete = false
  const metrics = sectionMetricsSchema.parse({
    sectionId: input.sectionId,
    referenceDigest: region.digest,
    renderDigest: imageDigest(render),
    maskedSsim: comparison.maskedSsim,
    maskShare: comparison.maskShare,
    detectionComplete,
    matches,
    extra,
    edgeMaxDistance,
    requiresEdge: edgePaths.length > 0,
    textFitVerified,
    productIntegrity: [],
    generatedProductIds: mapping.generation_requests
      .filter((r) => r.section_index === proof.index)
      .map((r) => r.element_id)
  })
  return { proof, metrics, problems, reference: region.png, render, comparison }
}
