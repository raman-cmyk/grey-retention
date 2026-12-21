// @vitest-environment node
import { describe, it, expect, afterEach, vi } from 'vitest'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import {
  runCloneFixture,
  baselineReportHtml,
  type CloneFixture
} from './clone-harness'
import { blueprint, section } from '@/features/email/design-engine/fixtures'
const dirs: string[] = []
afterEach(async () => {
  await Promise.all(
    dirs.splice(0).map((d) => rm(d, { recursive: true, force: true }))
  )
})
const png = (height: number) =>
  sharp({ create: { width: 600, height, channels: 3, background: '#ffffff' } })
    .png()
    .toBuffer()
async function fixture(): Promise<CloneFixture> {
  return {
    id: 'sample',
    title: '<script>bad</script>',
    blueprint: blueprint({
      margin: { top: 0, bottom: 0 },
      bottom: 0,
      sections: [section({ items: [], height: 100, bottom: 0 })]
    }),
    reference: await png(100),
    rendered: await png(100),
    planner: { sample: true },
    html: '<p>sample</p>',
    gatePlan: null,
    facts: null,
    designerFamily: 'claude',
    sections: [
      {
        sectionId: 's1',
        distinctiveDetails: ['Square CTA'],
        masks: [],
        masksVerified: false
      }
    ],
    checklist: [
      { id: 'cta', label: 'Square CTA', sections: ['s1'], detail: 'Square CTA' }
    ],
    capture: {
      mode: 'historical',
      durationMs: null,
      costMicro: null,
      billingComplete: false
    },
    blocked: []
  }
}
async function folder() {
  const d = await mkdtemp(join(tmpdir(), 'clone-harness-'))
  dirs.push(d)
  return d
}
describe('truthful Phase 1 fixture reports', () => {
  it('does not call matching pixels a verified clone', async () => {
    const d = await folder(),
      r = await runCloneFixture(await fixture(), d)
    expect(r.sections[0].ssim).toBeCloseTo(1)
    expect(r.status).toBe('BLOCKED')
    expect(r.sections[0].status).toBe('UNVERIFIED')
    expect(r.checklist[0].status).toBe('UNVERIFIED')
    expect(r.capture.costMicro).toBeNull()
    expect(await readFile(join(d, 'planner.json'), 'utf8')).toContain('sample')
  })
  it('retains the unmeasured footer instead of scaling it away', async () => {
    const f = await fixture()
    f.reference = await png(120)
    const r = await runCloneFixture(f, await folder())
    expect(r.geometry).toEqual({
      blueprintHeight: 100,
      referenceHeight: 120,
      renderHeight: 100
    })
    expect(r.sections.at(-1)?.sectionId).toBe('unmeasured-tail')
    expect(r.sections.at(-1)?.reasons.join(' ')).toContain('missing pixels')
    expect(r.status).toBe('BLOCKED')
  })
  it('renders missing fixture inputs as a blocked report', async () => {
    const f = await fixture()
    f.reference = null
    f.rendered = null
    const r = await runCloneFixture(f, await folder())
    expect(r.sections).toEqual([])
    expect(r.blocked.join(' ')).toContain('missing')
  })
  it('saves the first baseline once and shows later score deltas', async () => {
    const f = await fixture(),
      d = await folder(),
      first = await runCloneFixture(f, d)
    const saved = await readFile(join(d, 'BASELINE.json'), 'utf8')
    f.title = 'Second run'
    const second = await runCloneFixture(f, d, undefined, {
      run: 'baseline',
      report: first
    })
    expect(await readFile(join(d, 'BASELINE.json'), 'utf8')).toBe(saved)
    expect(second.previous?.sections[0].delta).toBeCloseTo(0)
  })
  it('does not run the whole reviewer after an unresolved section', async () => {
    const whole = vi.fn(),
      reviewer = {
        section: vi.fn().mockRejectedValue(Error('unknown')),
        whole,
        costMicro: () => null
      }
    const r = await runCloneFixture(await fixture(), await folder(), reviewer)
    expect(whole).not.toHaveBeenCalled()
    expect(r.sections[0].review).toBeNull()
    expect(r.sections[0].reasons.join(' ')).toContain('unresolved')
  })
  it('escapes injected fixture and reviewer text in the local report', async () => {
    const r = await runCloneFixture(await fixture(), await folder())
    const html = baselineReportHtml(r)
    expect(html).not.toContain('<script>bad</script>')
    expect(html).toContain('&lt;script&gt;bad&lt;/script&gt;')
    expect(html).toContain('Content-Security-Policy')
  })
})
