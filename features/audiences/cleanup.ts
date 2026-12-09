import type { SegmentIdea } from './insights'

export const listCleanupHref = '/audiences?tab=segments&view=cleanup'

export function isSuppressionCandidate(idea: SegmentIdea) {
  return idea.key === 'lost_one_time' || idea.key.startsWith('segment_')
}

/** Candidate groups can overlap. Report one group's size instead of adding counts. */
export function largestSuppressionCandidate(ideas: SegmentIdea[]) {
  return ideas.reduce<SegmentIdea | null>(
    (largest, idea) =>
      isSuppressionCandidate(idea) && idea.people > (largest?.people ?? 0)
        ? idea
        : largest,
    null
  )
}
