import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { measureCloneReference } from '../../features/figma-design/clone-measure-reference.ts'
import { refineCloneMeasurement } from '../../features/figma-design/clone-refine-measurement.ts'
import { cloneAnalysisScopes } from '../../features/figma-design/clone-analysis-batches.ts'
import { cloneParallel } from '../../features/figma-design/clone-loop.ts'
import { referenceTextDetector } from './clone-ocr.mjs'
import { atomicJson } from './run-stage.mjs'
/** Actual local pixels and OCR own geometry. Model misses cause bounded, targeted remeasurement. */
export async function analyseMeasuredClone({
  directory,
  job,
  call,
  initial,
  stopAfterAnalysis = false,
  log = () => {}
}) {
  const folder = join(directory, 'clones', job.id)
  await mkdir(folder, { recursive: true, mode: 0o700 })
  let state
  {
    try {
      state = JSON.parse(
        await readFile(join(folder, 'measurements.json'), 'utf8')
      )
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
  state ??= initial
  if (!state) {
    const detector = await referenceTextDetector()
    try {
      const measured = await measureCloneReference(
        {
          source: Buffer.from(job.request.referenceImage.base64, 'base64'),
          blueprint: job.request.swap.source
        },
        {
          ocr: (id, png, options) => detector.measureDetailed(id, png, options)
        }
      )
      if (!measured.geometryCertified)
        throw Error('clone_source_requires_canonical_refresh')
      state = {
        revision: 0,
        measurements: {
          sourceDigest: measured.sourceDigest,
          sections: measured.sections.map((s) => ({ ...s, png: undefined }))
        }
      }
      await atomicJson(join(folder, 'measurements.json'), state)
    } finally {
      await detector.close()
    }
  }
  // Hydrate from source on every resume; never use a JSON-serialized Buffer as evidence.
  const { hydrated } =
    await import('../../features/figma-design/clone-runtime-source.ts')
  for (;;) {
    const sections = await hydrated(job, state.measurements)
    await call({
      action: 'measure',
      revision: state.revision,
      measurements: state.measurements
    })
    const tasks = sections.flatMap((section) =>
      section.measurement.elements.length > 40
        ? cloneAnalysisScopes(section).map((_, batch) => ({ section, batch }))
        : [{ section }]
    )
    const completed = await cloneParallel(tasks, async ({ section, batch }) => {
      let result
      for (let repairRound = 0; repairRound <= 3; repairRound++) {
        try {
          result = await call({
            action: 'analyse',
            sectionId: section.id,
            repairRound,
            ...(batch === undefined ? {} : { batch })
          })
          break
        } catch (error) {
          if (
            repairRound === 3 ||
            !/^clone_analyst_(unknown_|unmeasured_|missing_|invented_|element_coverage)/.test(
              error.message
            )
          )
            throw error
        }
      }
      await atomicJson(
        join(
          folder,
          'analysis-' +
            state.revision +
            '-' +
            section.id +
            (batch === undefined ? '' : '-batch-' + batch) +
            '.json'
        ),
        result
      )
      log({
        stage: 'analyse',
        section: section.id,
        batch,
        status: result.output.status,
        reasons: result.output.reasons.length
      })
      return { sectionId: section.id, batch, result }
    })
    const results = []
    for (const section of sections) {
      const items = completed.filter((c) => c.sectionId === section.id)
      const result =
        items[0].batch === undefined
          ? items[0].result
          : await call({ action: 'assemble-analysis', sectionId: section.id })
      await atomicJson(
        join(folder, 'analysis-' + state.revision + '-' + section.id + '.json'),
        result
      )
      results.push(result.output)
    }
    if (stopAfterAnalysis)
      return {
        status: results.every((r) => r.status === 'analysed')
          ? 'analysed'
          : 'needs-remeasurement',
        sections,
        analyses: results,
        revision: state.revision
      }
    if (results.every((r) => r.status === 'analysed'))
      return { sections, analyses: results, revision: state.revision }
    if (state.revision === 3)
      return {
        status: 'flagged',
        stage: 'analyse',
        sections,
        analyses: results
      }
    let changed = false
    const next = [],
      detector = await referenceTextDetector()
    try {
      for (const [i, section] of sections.entries()) {
        const misses = results[i].analysis.missed
        const measurement = misses.length
          ? await refineCloneMeasurement({
              png: section.png,
              measurement: section.measurement,
              missed: misses,
              revision: state.revision + 1,
              ocr: (id, png, options) =>
                detector.measureDetailed(id, png, options)
            })
          : section.measurement
        if (JSON.stringify(measurement) !== JSON.stringify(section.measurement))
          changed = true
        next.push({ ...section, png: undefined, measurement })
      }
    } finally {
      await detector.close()
    }
    if (!changed)
      return {
        status: 'flagged',
        stage: 'analyse',
        sections,
        analyses: results
      }
    state = {
      revision: state.revision + 1,
      measurements: {
        sourceDigest: state.measurements.sourceDigest,
        sections: next
      }
    }
    await atomicJson(join(folder, 'measurements.json'), state)
  }
}
