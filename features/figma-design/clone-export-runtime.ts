import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import {
  captureDesign,
  type CaptureDesign
} from '@/features/email-replica/capture'
import type { FigmaJob } from './jobs'
import type { CloneStageStore } from './clone-stage-store'
import { nativeCloneEvidenceSchema } from './clone-native-evidence'
import { nativeCloneProofSchema } from './clone-native-proof'
import { readClonePrivateImage } from './clone-native-metrics'
import { cloneAcceptanceSchema } from './clone-acceptance'
import { referenceRegions, compareSectionImages } from './clone-images'
import { originalFor } from './clone-runtime-source'
import { imageDigest } from './clone-quality'
import { checkCloneExportContent } from './clone-export-content'
import { flagMeasuredClone } from './clone-flag'
export const cloneExportCommand = z.strictObject({
  action: z.literal('check-export'),
  job: z.uuid(),
  lease: z.uuid(),
  round: z.int().min(0).max(3),
  mapRound: z.int().min(0).max(3),
  copyRound: z.int().min(0).max(3),
  html: z.string().min(1).max(500000),
  flagOnFailure: z.boolean().default(false)
})
/** Only code-rendered HTML and completed independent native reviews can produce final acceptance. */
export async function checkNativeCloneExport(
  db: SupabaseClient<Database>,
  job: FigmaJob,
  store: CloneStageStore,
  raw: unknown,
  capture: CaptureDesign = captureDesign
) {
  const input = cloneExportCommand.parse(raw),
    quality = await store.read(
      'quality:' + input.round,
      z.object({ pass: z.literal(true) })
    ),
    evidence = await store.read(
      'native-evidence:' + input.round,
      nativeCloneEvidenceSchema
    )
  void quality
  if (!evidence.readback) throw Error('clone_export_readback_required')
  const geometry = referenceRegions(originalFor(job).blueprint),
    texts = []
  for (const section of evidence.readback) {
    const id = geometry.regions[section.index]?.sectionId
    if (!id) throw Error('clone_export_unknown_section')
    const proof = await store.read(
      'native-proof:' + input.mapRound + ':' + input.copyRound + ':' + id,
      nativeCloneProofSchema
    )
    for (const node of section.nodes.filter((n) => n.type === 'TEXT')) {
      const e = proof.elements.find(
        (e) => e.id === (node.logicalElementId ?? node.elementId)
      )
      if (!e || !node.characters)
        throw Error('clone_export_unbound_native_text')
      texts.push({
        id: node.elementId,
        text: node.characters,
        live: e.text?.live === true && Math.abs(node.rotation) < 0.01
      })
    }
  }
  const failed = async (problems: string[], exportSsim?: number) => {
    if (input.flagOnFailure)
      await flagMeasuredClone(
        db,
        job,
        problems.map((reason) => ({
          gate: 'G10',
          sectionIndex: 0,
          elementIds: [],
          reason,
          step: 'EXPORTER'
        })),
        geometry.regions.map((r, index) => ({ id: r.sectionId, index }))
      )
    return {
      pass: false,
      problems,
      ...(exportSsim === undefined ? {} : { exportSsim })
    }
  }
  if (Buffer.byteLength(input.html) > 50000)
    return failed(['HTML exceeds the 50,000-byte export limit'])
  const links = [
      ...new Set(
        evidence.readback.flatMap((s) =>
          s.nodes.flatMap((n) => (n.link ? [n.link] : []))
        )
      )
    ],
    problems = checkCloneExportContent(input.html, { texts, links })
  if (problems.length) return failed(problems)
  const native = await readClonePrivateImage(
      db,
      job,
      evidence.desktopPath,
      evidence.nativeDigest
    ),
    desktop = await capture(input.html, geometry.width, {
      textMarker: 'data-gros-live'
    }),
    phone = await capture(input.html, 375, { textMarker: 'data-gros-live' })
  if (
    desktop.width !== geometry.width ||
    desktop.height !== geometry.height ||
    phone.width !== 375 ||
    desktop.overflow ||
    phone.overflow
  )
    problems.push(
      'Rendered email dimensions differ from the approved native frame or overflow the phone viewport'
    )
  for (const view of [desktop, phone])
    for (const text of texts.filter((t) => t.live)) {
      const nodes = view.markedText?.filter((n) => n.id === text.id)
      if (
        nodes?.length !== 1 ||
        !nodes[0].visible ||
        !nodes[0].inside ||
        nodes[0].text.replace(/\s+/g, ' ').trim() !==
          text.text.replace(/\s+/g, ' ').trim()
      )
        problems.push(
          'Live native text is not visibly rendered inside the viewport: ' +
            text.id
        )
    }
  if (problems.length) return failed(problems)
  const comparison = await compareSectionImages({
    reference: native,
    rendered: Buffer.from(desktop.bytes),
    width: geometry.width,
    masks: []
  })
  if (comparison.maskedSsim < 0.95)
    problems.push('HTML-to-Figma similarity is below G10 (0.95)')
  if (problems.length) return failed(problems, comparison.maskedSsim)
  const phoneBytes = Buffer.from(phone.bytes),
    proof = cloneAcceptanceSchema.parse({
      pass: true,
      fileKey: evidence.figma.fileKey,
      frameId: evidence.figma.frameId,
      htmlDigest: imageDigest(Buffer.from(input.html)),
      nativeDigest: evidence.nativeDigest,
      sourceDigest: evidence.sourceDigest,
      phoneDigest: imageDigest(phoneBytes),
      exportSsim: comparison.maskedSsim,
      round: input.round
    })
  await store.run(
    'acceptance',
    { proof },
    cloneAcceptanceSchema,
    async () => proof
  )
  return {
    pass: true,
    exportSsim: comparison.maskedSsim,
    previews: [
      { mediaType: 'image/png', base64: native.toString('base64') },
      { mediaType: 'image/jpeg', base64: phoneBytes.toString('base64') }
    ]
  }
}
