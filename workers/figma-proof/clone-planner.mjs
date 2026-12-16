import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { runReferenceMeasurements } from '../../scripts/clone-measure-reference.mjs'
import { measureNativeCloneText } from './clone-text-fit.mjs'
import { atomicJson } from './run-stage.mjs'
/** The provider remains inside GROS. Local state contains only this job's private receipts. */
export async function planMeasuredClone({
  directory,
  job,
  runtime,
  binding,
  sessionId,
  measure = measureNativeCloneText,
  log = () => {}
}) {
  if (!job.request.cloneV2 || job.request.intent !== 'exact-clone')
    throw Error('clone_staged_job_required')
  const folder = join(directory, 'clones', job.id)
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const packet = join(folder, 'job.json')
  await atomicJson(packet, job)
  let summary
  try {
    summary = JSON.parse(
      await readFile(
        join(folder, 'measurements', 'measurement-summary.json'),
        'utf8'
      )
    )
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
    summary = await runReferenceMeasurements(
      packet,
      join(folder, 'measurements'),
      { log }
    )
  }
  if (!summary.geometryCertified)
    throw Error('clone_canonical_refresh_required')
  const sections = await Promise.all(
    summary.sections.map((s) =>
      readFile(join(folder, 'measurements', s.id + '.json'), 'utf8').then(
        JSON.parse
      )
    )
  )
  const call = async (command) =>
    runtime({ ...command, job: job.id, lease: job.lease_token })
  await call({
    action: 'measure',
    measurements: { sourceDigest: summary.sourceDigest, sections }
  })
  // Serial here keeps this design's bounded reservation inside its existing allowance.
  for (const section of sections) {
    const output = await call({ action: 'analyse', sectionId: section.id })
    await atomicJson(join(folder, 'analyse-' + section.id + '.json'), output)
    log({ analysed: section.id })
  }
  let mapping, mapRound
  for (mapRound = 0; mapRound <= 3; mapRound++) {
    mapping = await call({ action: 'map', round: mapRound })
    await atomicJson(join(folder, 'map-' + mapRound + '.json'), mapping)
    if (!mapping.problems.length) break
    log({ mappingRound: mapRound, problems: mapping.problems.length })
  }
  if (mapRound > 3) {
    await call({ action: 'flag', stage: 'map', mapRound: 3, round: 0 })
    return {
      status: 'flagged',
      stage: 'SLOT_MAPPER',
      problems: mapping.problems,
      folder
    }
  }
  const probes = await call({ action: 'fonts', mapRound })
  const identity = {
    directory,
    tenantId: job.tenant_id,
    pageId: binding.pages[2].id,
    fileKey: binding.fileKey ?? binding.file_key,
    sessionId,
    jobId: job.id
  }
  const fontReceipts = await measure({
    ...identity,
    round: 'font-' + mapRound,
    specs: probes.probes.map((p) => p.spec)
  })
  await call({ action: 'font-probes', mapRound, receipts: fontReceipts })
  let copy, fit, round
  for (round = 0; round <= 3; round++) {
    copy = await call({ action: 'copy', mapRound, round })
    await atomicJson(
      join(folder, 'copy-' + mapRound + '-' + round + '.json'),
      copy
    )
    const receipts = await measure({
      ...identity,
      round: 'copy-' + mapRound + '-' + round,
      specs: copy.specs
    })
    fit = await call({ action: 'fit', mapRound, round, receipts })
    await atomicJson(
      join(folder, 'fit-' + mapRound + '-' + round + '.json'),
      fit
    )
    if (fit.pass) break
    log({
      copyRound: round,
      problems: fit.problems.length,
      fitFailures: fit.failed.length
    })
  }
  if (round > 3) {
    await call({ action: 'flag', stage: 'copy', mapRound, round: 3 })
    return {
      status: 'flagged',
      stage: 'COPY_FITTER',
      problems: [
        ...fit.problems,
        ...fit.failed.map((f) => ({
          gate: 'G5',
          sectionIndex: f.sectionIndex,
          elementIds: [f.id],
          reason: f.reason,
          step: 'COPY_FITTER'
        }))
      ],
      folder
    }
  }
  const designs = []
  for (const section of sections) {
    const design = await call({
      action: 'design',
      mapRound,
      round,
      sectionId: section.id
    })
    await atomicJson(join(folder, 'design-' + section.id + '.json'), design)
    designs.push({
      ...design,
      section: {
        ...section,
        png: await readFile(join(folder, 'measurements', section.id + '.png'))
      }
    })
  }
  await writeFile(
    join(folder, 'planning-complete.json'),
    JSON.stringify({ mapRound, round, sourceDigest: summary.sourceDigest }),
    { mode: 0o600 }
  )
  return {
    status: 'planned',
    mapping: mapping.output,
    copy: copy.output,
    designs,
    folder,
    mapRound,
    round,
    summary
  }
}
