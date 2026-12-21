import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import type { Blueprint } from '@/features/email/design-engine/blueprint'
import { referenceRegions, compareSectionImages } from './clone-images'
import { imageDigest, type CloneBox } from './clone-quality'
import {
  checkClonePlan,
  type CloneGatePlan,
  type CloneGateFacts
} from './clone-plan-gates'
import {
  baselineSectionReviewSchema,
  baselineWholeReviewSchema
} from './clone-baseline-review-schema'
import type { z } from 'zod'

export type BaselineSectionReview = z.infer<typeof baselineSectionReviewSchema>
export type BaselineWholeReview = z.infer<typeof baselineWholeReviewSchema>
export type CloneFixture = {
  id: string
  title: string
  blueprint: Blueprint | null
  reference: Buffer | null
  rendered: Buffer | null
  planner: unknown
  html: string | null
  gatePlan: CloneGatePlan | null
  facts: CloneGateFacts | null
  designerFamily: 'claude' | 'gemini' | 'openai' | 'unknown'
  sections: {
    sectionId: string
    distinctiveDetails: string[]
    masks: CloneBox[]
    masksVerified: boolean
  }[]
  checklist: {
    id: string
    label: string
    sections: string[]
    detail: string
    codeGates?: ('G1' | 'G2' | 'G3' | 'G9')[]
    gateReasonIncludes?: string[]
  }[]
  capture: {
    mode: 'historical' | 'live'
    durationMs: number | null
    costMicro: number | null
    billingComplete: boolean
  }
  blocked: string[]
}
type SectionReport = {
  sectionId: string
  index: number
  ssim: number | null
  masked: boolean
  referenceDigest: string
  renderDigest: string
  referenceImage: string
  renderImage: string
  pairImage: string
  heatmapImage: string
  status: 'PASS' | 'FAIL' | 'UNVERIFIED'
  reasons: string[]
  review: BaselineSectionReview | null
}
export type CloneBaselineReport = {
  fixtureId: string
  title: string
  version: 1
  phase: 1
  status: 'PASS' | 'BLOCKED'
  sourceDigest: string | null
  renderDigest: string | null
  planDigest: string | null
  geometry: {
    blueprintHeight: number
    referenceHeight: number
    renderHeight: number
  } | null
  gates: ReturnType<typeof checkClonePlan> | null
  sections: SectionReport[]
  whole: BaselineWholeReview | null
  blocked: string[]
  checklist: {
    id: string
    label: string
    status: 'PASS' | 'FAIL' | 'UNVERIFIED'
    evidence: string
  }[]
  capture: CloneFixture['capture']
  reviewTimeMs: number
  reviewCostMicro: number | null
  previous: {
    run: string
    sections: {
      sectionId: string
      previous: number | null
      current: number | null
      delta: number | null
    }[]
  } | null
}
export type BaselineReviewPorts = {
  section: (input: {
    sectionId: string
    index: number
    reference: Buffer
    render: Buffer
    sideBySide: Buffer
    heatmap: Buffer
    ssim: number
    masked: boolean
    details: string[]
  }) => Promise<BaselineSectionReview>
  whole: (input: {
    reference: Buffer
    render: Buffer
    indices: number[]
  }) => Promise<BaselineWholeReview>
  // Exact recorded provider spend, not an estimate or a synthetic zero.
  costMicro: () => number | null
}
const escape = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!
  )
const save = (path: string, value: string | Buffer) =>
  writeFile(path, value, { mode: 0o600 })
const fileId = (id: string) => {
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id))
    throw Error('clone_fixture_invalid_id')
  return id
}
/** Never stretches a shortened result; missing pixels stay visible as blank diagnostic space. */
async function canvas(bytes: Buffer, width: number) {
  const png = await sharp(bytes, { limitInputPixels: 32000000 })
    .resize({ width })
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .png()
    .toBuffer()
  const meta = await sharp(png).metadata()
  return { png, height: meta.height! }
}
async function crop(bytes: Buffer, actualHeight: number, box: CloneBox) {
  const top = Math.round(box.y),
    height = Math.round(box.height),
    width = Math.round(box.width)
  const count = Math.max(0, Math.min(actualHeight - top, height))
  const composites = count
    ? [
        {
          input: await sharp(bytes)
            .extract({ left: 0, top, width, height: count })
            .png()
            .toBuffer(),
          left: 0,
          top: 0
        }
      ]
    : []
  return sharp({
    create: { width, height, channels: 3, background: '#ffffff' }
  })
    .composite(composites)
    .png()
    .toBuffer()
}
export async function runCloneFixture(
  fixture: CloneFixture,
  directory: string,
  reviewer?: BaselineReviewPorts,
  previous?: { run: string; report: CloneBaselineReport }
) {
  fileId(fixture.id)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const report: CloneBaselineReport = {
    fixtureId: fixture.id,
    title: fixture.title,
    version: 1,
    phase: 1,
    status: 'BLOCKED',
    sourceDigest: fixture.reference ? imageDigest(fixture.reference) : null,
    renderDigest: fixture.rendered ? imageDigest(fixture.rendered) : null,
    planDigest: fixture.planner
      ? imageDigest(Buffer.from(JSON.stringify(fixture.planner)))
      : null,
    geometry: null,
    gates: null,
    sections: [],
    whole: null,
    blocked: [...fixture.blocked],
    checklist: [],
    capture: fixture.capture,
    reviewTimeMs: 0,
    reviewCostMicro: null,
    previous: null
  }
  if (fixture.planner)
    await save(
      join(directory, 'planner.json'),
      JSON.stringify(fixture.planner, null, 2)
    )
  if (fixture.reference)
    await save(join(directory, 'reference.png'), fixture.reference)
  if (fixture.rendered)
    await save(join(directory, 'figma.png'), fixture.rendered)
  if (fixture.html) await save(join(directory, 'email.html'), fixture.html)
  else report.blocked.push('No exported HTML was captured.')
  if (fixture.gatePlan && fixture.facts) {
    await save(
      join(directory, 'gate-inputs.json'),
      JSON.stringify({ plan: fixture.gatePlan, facts: fixture.facts }, null, 2)
    )
    if (
      !fixture.reference ||
      fixture.facts.evidence?.referenceDigest !== report.sourceDigest
    )
      report.blocked.push(
        'Plan-gate reference evidence is missing or bound to different pixels.'
      )
    const safeFacts =
      fixture.facts.evidence?.referenceDigest === report.sourceDigest
        ? fixture.facts
        : { ...fixture.facts, evidence: null }
    report.gates = checkClonePlan(fixture.gatePlan, safeFacts)
  } else
    report.blocked.push(
      'Planner JSON or verified catalog/gate inputs are unavailable.'
    )
  const started = Date.now()
  if (fixture.reference && fixture.rendered && fixture.blueprint) {
    const plan = referenceRegions(fixture.blueprint)
    const [source, target] = await Promise.all([
      canvas(fixture.reference, plan.width),
      canvas(fixture.rendered, plan.width)
    ])
    report.geometry = {
      blueprintHeight: plan.height,
      referenceHeight: source.height,
      renderHeight: target.height
    }
    if (
      Math.abs(plan.height - source.height) > 2 ||
      Math.abs(plan.height - target.height) > 2
    )
      report.blocked.push(
        'Screenshot/blueprint/native heights differ; missing pixels were not resized away.'
      )
    const regions = [...plan.regions]
    const tail = Math.max(source.height, target.height) - plan.height
    if (tail > 2)
      regions.push({
        sectionId: 'unmeasured-tail',
        box: { x: 0, y: plan.height, width: plan.width, height: tail }
      })
    for (const [index, region] of regions.entries()) {
      const id = fileId(region.sectionId),
        settings = fixture.sections.find((s) => s.sectionId === id)
      const [reference, rendered] = await Promise.all([
        crop(source.png, source.height, region.box),
        crop(target.png, target.height, region.box)
      ])
      const masks = settings?.masksVerified ? settings.masks : []
      const compared = await compareSectionImages({
        reference,
        rendered,
        width: plan.width,
        masks
      })
      const reasons: string[] = []
      if (!settings?.masksVerified)
        reasons.push(
          'Photo masks are not verified; this score is an unmasked diagnostic.'
        )
      if (compared.maskShare > 0.6)
        reasons.push('Over 60% masked; the section cannot be verified.')
      if (compared.maskedSsim < 0.85) reasons.push('Layout SSIM is below 0.85.')
      if (
        region.box.y + region.box.height >
        Math.min(source.height, target.height)
      )
        reasons.push(
          'The corresponding source/render region is missing pixels.'
        )
      let review: BaselineSectionReview | null = null
      if (reviewer) {
        try {
          review = baselineSectionReviewSchema.parse(
            await reviewer.section({
              sectionId: id,
              index,
              reference,
              render: rendered,
              sideBySide: compared.sideBySide,
              heatmap: compared.heatmap,
              ssim: compared.maskedSsim,
              masked: !!settings?.masksVerified,
              details: settings?.distinctiveDetails ?? []
            })
          )
          if (review.section_index !== index)
            throw Error('Section index differs')
          const details = settings?.distinctiveDetails ?? []
          if (
            review.detail_checklist.length !== details.length ||
            details.some(
              (d) =>
                review!.detail_checklist.filter((c) => c.detail === d)
                  .length !== 1
            )
          )
            throw Error('Detail coverage differs')
        } catch {
          review = null
          reasons.push(
            'Independent reviewer call is unresolved; inspect the saved intent and run log before retrying.'
          )
        }
      } else reasons.push('No real Gemini review has run.')
      if (
        fixture.designerFamily !== 'claude' &&
        fixture.designerFamily !== 'openai'
      )
        reasons.push(
          'Independent designer/reviewer model families have not been established.'
        )
      // C2/C7 and font receipts arrive in later phases. Phase 1 reports never forge them.
      reasons.push(
        'Element, edge and actual-font match measurements await later phases.'
      )
      if (
        review?.verdict === 'FAIL' ||
        review?.defects.some((d) => d.severity !== 'minor') ||
        review?.detail_checklist.some((d) => d.status !== 'PRESENT')
      )
        reasons.push(
          'Visual review contains a failed detail or critical/major defect.'
        )
      const assets = {
        referenceImage: id + '.reference.png',
        renderImage: id + '.render.png',
        pairImage: id + '.pair.png',
        heatmapImage: id + '.heatmap.png'
      }
      await Promise.all([
        save(join(directory, assets.referenceImage), reference),
        save(join(directory, assets.renderImage), rendered),
        save(join(directory, assets.pairImage), compared.sideBySide),
        save(join(directory, assets.heatmapImage), compared.heatmap)
      ])
      report.sections.push({
        sectionId: id,
        index,
        ssim: compared.maskedSsim,
        masked: !!settings?.masksVerified,
        referenceDigest: imageDigest(reference),
        renderDigest: imageDigest(rendered),
        ...assets,
        status: reasons.length
          ? review?.verdict === 'FAIL' || compared.maskedSsim < 0.85
            ? 'FAIL'
            : 'UNVERIFIED'
          : 'PASS',
        reasons,
        review
      })
    }
    if (
      reviewer &&
      report.sections.every((s) => s.status === 'PASS') &&
      !report.blocked.length &&
      !report.gates?.length
    ) {
      try {
        report.whole = baselineWholeReviewSchema.parse(
          await reviewer.whole({
            reference: source.png,
            render: target.png,
            indices: report.sections.map((s) => s.index)
          })
        )
      } catch {
        report.blocked.push('Whole-email review is unresolved.')
      }
    }
  } else
    report.blocked.push(
      'Reference image, measured blueprint or real Figma frame PNG is missing.'
    )
  report.reviewTimeMs = Date.now() - started
  report.reviewCostMicro = reviewer?.costMicro() ?? null
  for (const row of fixture.checklist) {
    const codeFailures = (report.gates ?? []).filter(
      (g) =>
        row.codeGates?.includes(g.gate) &&
        g.sectionIds.some((s) => row.sections.includes(s)) &&
        (!row.gateReasonIncludes?.length ||
          row.gateReasonIncludes.some((word) =>
            g.reason.toLowerCase().includes(word.toLowerCase())
          ))
    )
    if (codeFailures.length) {
      report.checklist.push({
        id: row.id,
        label: row.label,
        status: 'FAIL',
        evidence: codeFailures.map((f) => f.gate + ': ' + f.reason).join(' | ')
      })
      continue
    }
    const sections = report.sections.filter((s) =>
      row.sections.includes(s.sectionId)
    )
    const details = sections.flatMap(
      (s) =>
        s.review?.detail_checklist.filter((d) => d.detail === row.detail) ?? []
    )
    const status = details.some((d) => d.status !== 'PRESENT')
      ? 'FAIL'
      : details.length === row.sections.length &&
          sections.every((s) => s.status === 'PASS')
        ? 'PASS'
        : 'UNVERIFIED'
    report.checklist.push({
      id: row.id,
      label: row.label,
      status,
      evidence:
        details.map((d) => d.evidence).join(' | ') ||
        'No independent evidence yet.'
    })
  }
  if (previous)
    report.previous = {
      run: previous.run,
      sections: report.sections.map((s) => {
        const old =
          previous.report.sections.find((p) => p.sectionId === s.sectionId)
            ?.ssim ?? null
        return {
          sectionId: s.sectionId,
          previous: old,
          current: s.ssim,
          delta: old !== null && s.ssim !== null ? s.ssim - old : null
        }
      })
    }
  if (
    !report.blocked.length &&
    report.gates?.length === 0 &&
    report.sections.length &&
    report.sections.every((s) => s.status === 'PASS') &&
    report.whole?.verdict === 'PASS' &&
    report.whole.same_design === 'YES' &&
    !report.whole.issues.some((i) => i.severity !== 'minor')
  )
    report.status = 'PASS'
  await save(
    join(directory, 'report.json'),
    JSON.stringify(report, null, 2) + '\n'
  )
  await save(join(directory, 'index.html'), baselineReportHtml(report))
  // Baseline is write-once, even when later runs improve or fail.
  try {
    await writeFile(
      join(directory, 'BASELINE.json'),
      JSON.stringify(report, null, 2) + '\n',
      { flag: 'wx', mode: 0o600 }
    )
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
  }
  return report
}
export function baselineReportHtml(r: CloneBaselineReport) {
  const rows = (items: string[]) =>
    items.map((s) => '<li>' + escape(s) + '</li>').join('')
  return (
    '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src \'self\' data:; style-src \'unsafe-inline\'"><title>' +
    escape(r.title) +
    '</title><style>body{font:15px/1.5 system-ui;margin:32px;max-width:1500px;color:#182024}table{border-collapse:collapse;width:100%}td,th{padding:8px;border:1px solid #ccc;text-align:left}img{max-width:100%;height:auto}pre{white-space:pre-wrap}section{margin:32px 0}small{color:#555}</style></head><body><h1>' +
    escape(r.title) +
    '</h1><p>Phase 1 · ' +
    r.status +
    ' · ' +
    escape(r.capture.mode) +
    ' evidence</p><p>Capture time: ' +
    escape(r.capture.durationMs ?? 'unknown') +
    ' ms; capture cost: ' +
    escape(r.capture.costMicro ?? 'unknown') +
    ' micro-USD; billing complete: ' +
    r.capture.billingComplete +
    '. Review/analysis time: ' +
    r.reviewTimeMs +
    ' ms; review cost: ' +
    escape(r.reviewCostMicro ?? 'not measured') +
    ' micro-USD.</p><p>Source digest: ' +
    escape(r.sourceDigest) +
    '</p><pre>' +
    escape(JSON.stringify(r.geometry)) +
    '</pre><ul>' +
    rows(r.blocked) +
    '</ul><h2>Plan gates</h2><table><tr><th>Gate</th><th>Sections</th><th>Reason</th></tr>' +
    (r.gates
      ? ['G1', 'G2', 'G3', 'G9']
          .map((g) => {
            const failures = r.gates!.filter((f) => f.gate === g)
            return failures.length
              ? failures
                  .map(
                    (f) =>
                      '<tr><td>' +
                      g +
                      ' FAIL</td><td>' +
                      escape(f.sectionIds.join(', ')) +
                      '</td><td>' +
                      escape(f.reason) +
                      '</td></tr>'
                  )
                  .join('')
              : '<tr><td>' +
                  g +
                  ' PASS</td><td></td><td>Verified plan checks passed.</td></tr>'
          })
          .join('')
      : '<tr><td colspan="3">UNVERIFIED: gate input missing</td></tr>') +
    '</table><h2>Fixture checklist</h2><table><tr><th>Check</th><th>Result</th><th>Evidence</th></tr>' +
    r.checklist
      .map(
        (c) =>
          '<tr><td>' +
          escape(c.label) +
          '</td><td>' +
          c.status +
          '</td><td>' +
          escape(c.evidence) +
          '</td></tr>'
      )
      .join('') +
    '</table>' +
    r.sections
      .map(
        (s) =>
          '<section><h2>' +
          escape(s.sectionId) +
          ' · ' +
          s.status +
          '</h2><p>' +
          (s.masked ? 'Masked' : 'Unmasked diagnostic') +
          ' SSIM: ' +
          s.ssim?.toFixed(4) +
          '</p><img loading="lazy" src="' +
          escape(s.pairImage) +
          '" alt="Reference and actual Figma render"><details><summary>Difference heatmap</summary><img loading="lazy" src="' +
          escape(s.heatmapImage) +
          '" alt="Difference heatmap"></details><ul>' +
          rows(s.reasons) +
          '</ul><pre>' +
          escape(JSON.stringify(s.review, null, 2)) +
          '</pre></section>'
      )
      .join('') +
    '<h2>Whole-email review</h2><pre>' +
    escape(
      r.whole
        ? JSON.stringify(r.whole, null, 2)
        : 'Not run: section checks have not all passed.'
    ) +
    '</pre><h2>Previous phase comparison</h2><pre>' +
    escape(
      r.previous
        ? JSON.stringify(r.previous, null, 2)
        : 'First baseline; no previous phase.'
    ) +
    '</pre></body></html>'
  )
}
export async function readPreviousReport(path: string) {
  return JSON.parse(await readFile(path, 'utf8')) as CloneBaselineReport
}
