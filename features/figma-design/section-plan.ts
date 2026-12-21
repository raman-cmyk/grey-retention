import { createHash } from 'node:crypto'
import { blueprintSchema } from '@/features/email/design-engine/blueprint'
import { checkArtworks, type ArtworkDocument } from './artwork'
import { assertExactLayout } from './exact-layout'
import type { ExactCloneInput } from './exact-clone'
export type SectionPlanState = {
  version: string
  fingerprint: string
  documents: (ArtworkDocument | null)[]
}
/** Bounded output groups, durable successful groups, no automatic retry of failed calls. */
export async function planExactSections(
  input: ExactCloneInput,
  options: {
    version: string
    previous?: unknown
    plan: (input: ExactCloneInput, index: number) => Promise<ArtworkDocument>
    save: (state: SectionPlanState) => Promise<void>
  }
): Promise<ArtworkDocument> {
  const count = Math.ceil(input.reference.sections.length / 2)
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        reference: input.reference,
        originalDigest: createHash('sha256')
          .update(input.original.base64)
          .digest('hex'),
        workspace: input.workspace,
        archive: input.archive,
        rules: input.rules,
        copy: input.copy
      })
    )
    .digest('hex')
  const cached = options.previous as SectionPlanState | undefined
  const state: SectionPlanState =
    cached?.version === options.version &&
    cached.fingerprint === fingerprint &&
    Array.isArray(cached.documents) &&
    cached.documents.length === count
      ? structuredClone(cached)
      : {
          version: options.version,
          fingerprint,
          documents: Array(count).fill(null)
        }
  const allowed = input.archive.assets.filter((a) => a.active).map((a) => a.url)
  const sourceFor = (index: number) => ({
    ...input.reference,
    sections: input.reference.sections.slice(index * 2, index * 2 + 2),
    margin: {
      top: index === 0 ? input.reference.margin.top : 0,
      bottom: index === count - 1 ? input.reference.margin.bottom : 0
    },
    bottom: index === count - 1 ? input.reference.bottom : 0
  })
  const validate = (index: number, raw: ArtworkDocument) => {
    const { artworks, ...blueprint } = raw
    const doc: ArtworkDocument = blueprintSchema.parse(blueprint)
    doc.artworks = checkArtworks(doc, artworks, allowed)
    assertExactLayout(sourceFor(index), doc, allowed)
    return doc
  }
  for (let i = 0; i < count; i++)
    if (state.documents[i])
      state.documents[i] = validate(i, state.documents[i]!)
  let checkpoint = Promise.resolve()
  for (let at = 0; at < count; at += 3) {
    const results = await Promise.allSettled(
      Array.from({ length: Math.min(3, count - at) }, async (_, offset) => {
        const index = at + offset
        if (state.documents[index]) return
        const layerBudget =
          count <= 2
            ? Math.floor(250 / count)
            : index === 0 || index === count - 1
              ? 45
              : Math.floor(160 / (count - 2))
        const doc = validate(
          index,
          await options.plan(
            {
              ...input,
              reference: sourceFor(index),
              slice: {
                index,
                total: count,
                sectionOrdinals: sourceFor(index).sections.map(
                  (s) => s.ordinal
                ),
                layerBudget
              }
            },
            index
          )
        )
        if (
          (doc.artworks ?? []).reduce((n, a) => n + a.layers.length, 0) >
          layerBudget
        )
          throw Error('exact_clone_slice_layer_budget')
        state.documents[index] = doc
        checkpoint = checkpoint.then(() => options.save(structuredClone(state)))
        await checkpoint
      })
    )
    await checkpoint
    const failed = results.find((r) => r.status === 'rejected')
    if (failed?.status === 'rejected') throw failed.reason
  }
  const documents = state.documents as ArtworkDocument[]
  const merged: ArtworkDocument = {
    ...documents[0],
    margin: input.reference.margin,
    bottom: input.reference.bottom,
    sections: documents.flatMap((d) => d.sections),
    artworks: documents.flatMap((d, index) =>
      (d.artworks ?? []).map((a) => ({
        ...a,
        path: a.path.replace(/^s(\d+)/, (_, n) => 's' + (Number(n) + index * 2))
      }))
    )
  }
  assertExactLayout(input.reference, merged, allowed)
  merged.artworks = checkArtworks(merged, merged.artworks, allowed)
  return merged
}
