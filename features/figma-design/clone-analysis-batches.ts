import {
  measuredReferenceAnalysisSchema,
  type MeasuredReferenceAnalysis
} from './clone-reference-analysis-schema'
import { validateMeasuredAnalysis } from './clone-reference-validation'
import type { MeasuredReferenceSection } from './clone-measure-reference'
export const cloneAnalysisBatchSize = 25
export function cloneAnalysisScopes(section: MeasuredReferenceSection) {
  const ids = section.measurement.elements.map((e) => e.id),
    out: string[][] = []
  for (let i = 0; i < ids.length; i += cloneAnalysisBatchSize)
    out.push(ids.slice(i, i + cloneAnalysisBatchSize))
  return out
}
export function mergeCloneAnalyses(
  section: MeasuredReferenceSection,
  batches: MeasuredReferenceAnalysis[]
) {
  const scopes = cloneAnalysisScopes(section)
  if (!scopes.length || scopes.length !== batches.length)
    throw Error('clone_analysis_batch_coverage')
  batches.forEach((b, i) => validateMeasuredAnalysis(b, section, scopes[i]))
  const unique = <T>(items: T[]) => [
    ...new Map(items.map((x) => [JSON.stringify(x), x])).values()
  ]
  const merged = measuredReferenceAnalysisSchema.parse({
    ...batches[0],
    elements: batches.flatMap((b) => b.elements),
    scene_briefs: unique(batches.flatMap((b) => b.scene_briefs)),
    missed: unique(batches.flatMap((b) => b.missed)),
    unsupported: unique(batches.flatMap((b) => b.unsupported)),
    distinctive_details: unique(batches.flatMap((b) => b.distinctive_details)),
    confidence: Math.min(...batches.map((b) => b.confidence)),
    notes_for_designer: batches
      .map((b) => b.notes_for_designer)
      .join('\n')
      .slice(0, 300)
  })
  return validateMeasuredAnalysis(merged, section)
}
