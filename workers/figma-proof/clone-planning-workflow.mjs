import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { atomicJson } from './run-stage.mjs'
import { measureNativeCloneText } from './clone-text-fit.mjs'
import { readCloneFonts } from './clone-fonts.mjs'
/** Fixed, lease-bound stages. API checkpoints own model idempotency; local files own native receipts. */
export async function planMeasuredClone({
  directory,
  job,
  binding,
  sessionId,
  sections,
  call,
  measureText = measureNativeCloneText,
  readFonts = readCloneFonts,
  log = () => {}
}) {
  const folder = join(directory, 'clones', job.id)
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const stage = async (name, body) => {
    const result = await call(body)
    await atomicJson(join(folder, name + '.json'), result)
    return result
  }
  const fonts = await readFonts({ directory, job, binding, sessionId })
  await stage('font-inventory-server', {
    action: 'font-inventory',
    fileKey: binding.fileKey ?? binding.file_key,
    fonts
  })
  let mapped
  for (let round = 0; round <= 3; round++) {
    let result = await stage('map-' + round, { action: 'map', round })
    if (result.batchCount) {
      // The inventory call inspects the owned assets before a recheck can use them.
      if (round === 0)
        await stage('asset-rechecks', { action: 'refresh-assets', round })
      for (const batch of result.pending) {
        await stage('map-' + round + '-batch-' + batch, {
          action: 'map',
          round,
          batch
        })
        log({ stage: 'map-batch', round, batch, total: result.batchCount })
      }
      result = await stage('map-' + round, { action: 'map', round })
    }
    log({ stage: 'map', round, problems: result.problems.length })
    if (!result.problems.length) {
      mapped = { round, mapping: result.output }
      break
    }
    if (round === 3) {
      await call({ action: 'flag', stage: 'map', mapRound: round, round: 0 })
      return { status: 'flagged', stage: 'map', problems: result.problems }
    }
  }
  const native = {
    directory,
    tenantId: job.tenant_id,
    pageId: binding.pages[2].id,
    fileKey: binding.fileKey ?? binding.file_key,
    sessionId,
    jobId: job.id
  }
  const { probes } = await stage('font-probes', {
    action: 'fonts',
    mapRound: mapped.round
  })
  const metrics = await measureText({
    ...native,
    round: 'calibration-' + mapped.round,
    specs: probes.map((p) => p.spec)
  })
  await stage('font-metrics', {
    action: 'font-probes',
    mapRound: mapped.round,
    receipts: metrics
  })
  let copied
  for (let round = 0; round <= 3; round++) {
    const result = await stage('copy-' + round, {
      action: 'copy',
      mapRound: mapped.round,
      round
    })
    const receipts = await measureText({
      ...native,
      round: 'copy-' + mapped.round + '-' + round,
      specs: result.specs
    })
    const fit = await stage('fit-' + round, {
      action: 'fit',
      mapRound: mapped.round,
      round,
      receipts
    })
    log({
      stage: 'copy',
      round,
      problems: fit.problems.length,
      failed: fit.failed.length
    })
    if (fit.pass) {
      copied = { round, copy: result.output, receipts }
      break
    }
    if (round === 3) {
      await call({
        action: 'flag',
        stage: 'copy',
        mapRound: mapped.round,
        round
      })
      return {
        status: 'flagged',
        stage: 'copy',
        problems: fit.problems,
        failed: fit.failed
      }
    }
  }
  const designs = []
  for (const section of sections) {
    const design = await stage('design-' + section.id, {
      action: 'design',
      mapRound: mapped.round,
      round: copied.round,
      sectionId: section.id
    })
    if (
      design.section &&
      (design.section.id !== section.id ||
        JSON.stringify(design.section.box) !== JSON.stringify(section.box) ||
        design.section.measurement.source_digest !==
          section.measurement.source_digest)
    )
      throw Error('clone_design_source_changed')
    designs.push({
      ...design,
      section: { ...section, ...design.section, png: section.png }
    })
    log({
      stage: 'design',
      section: section.id,
      flags: design.plan.flags.length
    })
  }
  const planned = {
    status: 'planned',
    folder,
    mapRound: mapped.round,
    copyRound: copied.round,
    mapping: mapped.mapping,
    copy: copied.copy,
    designs
  }
  // Buffers are restored from the verified source on resume, never trusted from JSON.
  await writeFile(
    join(folder, 'planned.json'),
    JSON.stringify({
      ...planned,
      designs: designs.map((d) => ({
        ...d,
        section: { ...d.section, png: undefined }
      }))
    }),
    { mode: 0o600 }
  )
  return planned
}
