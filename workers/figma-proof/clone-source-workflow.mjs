import { hydrated } from '../../features/figma-design/clone-runtime-source.ts'
import { latestSectionAnalysis } from '../../features/figma-design/clone-runtime-source.ts'
import { analyseMeasuredClone } from './clone-analysis-workflow.mjs'
import { refineCloneObjects } from './clone-object-cv.mjs'

/** The server manifest is authoritative; resumes do not replay paid analysis or CV proposals. */
export async function prepareMeasuredClone({
  directory,
  job,
  call,
  analyse = analyseMeasuredClone,
  refine = refineCloneObjects,
  log = () => {}
}) {
  let state = await call({ action: 'source-state' })
  const read = async (key) => (await call({ action: 'read', key })).output
  if (state.status !== 'prepared') {
    const initial =
      state.status === 'measured'
        ? {
            revision: state.revision,
            measurements: await read(state.measureKey)
          }
        : undefined
    const analysed = await analyse({ directory, job, call, initial, log })
    if (analysed.status === 'flagged') return analysed
    const revision = analysed.revision
    if (revision >= 3)
      throw Error('clone_source_preparation_revision_exhausted')
    const store = {
      optional: async (key) => {
        try {
          return await read(key)
        } catch (e) {
          if (e.message === 'clone_prerequisite_incomplete:' + key) return null
          throw e
        }
      },
      read
    }
    for (const section of analysed.sections) {
      if (!state.evidence.productCounts[section.id]) continue
      let verified = false
      const analysis = await latestSectionAnalysis(
        store,
        section.id,
        revision ? ':' + revision : ''
      )
      for (let round = 0; round <= 2; round++) {
        const proposed = await call({
            action: 'segment-objects',
            sectionId: section.id,
            round
          }),
          result = await refine({
            section,
            analysis,
            proposal: proposed.output ?? proposed
          })
        if (result.measurement.problems.length) continue
        await call({
          action: 'refine-objects',
          sectionId: section.id,
          proposalRound: round,
          output: result.output
        })
        verified = true
        break
      }
      if (!verified)
        throw Error('clone_source_objects_unverified:' + section.id)
    }
    const measurements = {
      sourceDigest: state.sourceDigest,
      sections: analysed.sections.map(({ png, ...s }) => {
        void png
        return s
      })
    }
    await call({ action: 'measure', revision: revision + 1, measurements })
    for (const section of analysed.sections) {
      const result = await call({
        action: 'prepare-source',
        sectionId: section.id,
        revision: revision + 1
      })
      if (result.status !== 'analysed')
        throw Error('clone_source_preparation_incomplete:' + section.id)
      log({ stage: 'prepared', section: section.id })
    }
    state = await call({ action: 'source-state' })
  }
  if (state.status !== 'prepared')
    throw Error('clone_source_preparation_incomplete')
  const sections = await hydrated(job, await read(state.measureKey)),
    objectMasks = {}
  for (const region of state.regions)
    if (region.objectsKey)
      objectMasks[region.id] = await read(region.objectsKey)
  if (
    sections.length !== state.regions.length ||
    sections.some(
      (s) =>
        !state.regions.some(
          (r) => r.id === s.id && r.sourceDigest === s.measurement.source_digest
        )
    )
  )
    throw Error('clone_source_manifest_changed')
  return { status: 'prepared', sections, objectMasks }
}
