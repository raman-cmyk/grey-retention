import type { ReplicaOutput } from './contracts'
import type { ReplicaSource } from './source'
import { referenceSectionBlueprint } from './section-blueprint'

/** Geometry findings need the source visual; link/copy fixes use saved HTML. */
export function replicaRepairNeedsVisuals(issues: readonly string[]) {
  return issues.some((issue) =>
    /rendered|reference proportions|relative height|whitespace|content width|side spacing|column|heading hierarchy|image placements|image positions|button positions|navigation or call-to-action placements|text density|visual row|phone canvas/i.test(
      issue
    )
  )
}

/** Checks authored structure only. Browser geometry and aesthetics are separate. */
export function sectionFidelityIssues(
  output: ReplicaOutput,
  source: Pick<ReplicaSource, 'sections'>
) {
  const issues: string[] = []
  for (const section of source.sections) {
    const blueprint = section.blueprint
    const candidate = output.sections.find((s) => s.ordinal === section.ordinal)
    if (!blueprint || !candidate) continue
    const expected = blueprint.metrics
    const actual = referenceSectionBlueprint(candidate.html).metrics
    const legalFooter =
      /unsubscribe|manage (?:your )?preferences|view (?:this email )?in (?:your )?browser|organization\.full_address/i.test(
        section.html
      )
    const add = (reason: string) =>
      issues.push(`Section ${section.ordinal}: ${reason}`)
    if (expected.images >= 2 && expected.columns >= 2) {
      if (actual.images === 0)
        add(
          'Restore the real product photography in this visual row; do not replace it with a text-only section.'
        )
      else if (actual.columns < 2)
        add(
          'Preserve the reference multi-column visual row on desktop, with responsive stacking on phones.'
        )
    }
    if (
      !legalFooter &&
      expected.words >= 20 &&
      actual.words < Math.min(12, expected.words / 4)
    )
      add(
        'Restore the reference text density with specific, verified brand copy; this section has been reduced to too little content.'
      )
    if (
      !legalFooter &&
      expected.words >= 8 &&
      actual.words > Math.max(100, expected.words * 4)
    )
      add(
        'Shorten the copy to the reference text density without shrinking the typography or changing its layout.'
      )
  }
  return issues.slice(0, 20)
}

/** Unscoped, malformed or unknown-section findings require full correction. */
export function targetedRepairOrdinals(
  issues: string[],
  candidate: ReplicaOutput
) {
  if (!issues.length) return []
  const ordinals = new Set<number>()
  for (const issue of issues) {
    const match = /^Section (\d+):\s*\S/.exec(issue)
    if (!match) return []
    const ordinal = Number(match[1])
    if (!candidate.sections.some((s) => s.ordinal === ordinal)) return []
    ordinals.add(ordinal)
  }
  return [...ordinals].sort((a, b) => a - b)
}

/** Preserve source order and unaffected sections from the durable candidate. */
export function mergeReplicaRepair(
  candidate: ReplicaOutput,
  corrected: ReplicaOutput,
  issues: string[]
): ReplicaOutput | null {
  const ordinals = targetedRepairOrdinals(issues, candidate)
  if (!ordinals.length) return corrected
  const replacements = new Map(corrected.sections.map((s) => [s.ordinal, s]))
  if (
    replacements.size !== corrected.sections.length ||
    ordinals.some((ordinal) => !replacements.has(ordinal)) ||
    corrected.sections.some(
      (section) =>
        !candidate.sections.some(
          (original) => original.ordinal === section.ordinal
        )
    )
  )
    return null
  return {
    ...candidate,
    sections: candidate.sections.map((section) =>
      ordinals.includes(section.ordinal)
        ? replacements.get(section.ordinal)!
        : section
    ),
    limitations: [
      ...new Set([...candidate.limitations, ...corrected.limitations])
    ].slice(0, 6)
  }
}
