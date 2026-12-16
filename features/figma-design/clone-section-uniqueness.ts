import {
  clonePerceptualHash,
  clonePerceptualSimilarity
} from './clone-perceptual-hash'
/** Source comparisons distinguish legitimately repeated layouts from a copied output section. */
export async function cloneSectionUniqueness(
  sections: { id: string; reference: Buffer; native: Buffer }[]
) {
  const hashes = await Promise.all(
      sections.map(async (s) => ({
        id: s.id,
        reference: await clonePerceptualHash(s.reference),
        native: await clonePerceptualHash(s.native)
      }))
    ),
    problems: { sectionIds: string[]; reason: string }[] = []
  for (let i = 0; i < hashes.length; i++)
    for (let j = i + 1; j < hashes.length; j++) {
      const a = hashes[i],
        b = hashes[j]
      if (
        clonePerceptualSimilarity(a.native, b.native) >= 0.95 &&
        clonePerceptualSimilarity(a.reference, b.reference) < 0.95
      )
        problems.push({
          sectionIds: [a.id, b.id],
          reason:
            'Distinct source sections became perceptually near-identical native layouts'
        })
    }
  return problems
}
