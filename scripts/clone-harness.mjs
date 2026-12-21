#!/usr/bin/env node
import { readFile, writeFile, mkdir, access } from 'node:fs/promises'
import { resolve, dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { createClient } from '@supabase/supabase-js'
import sharp from 'sharp'
import { blueprintSchema } from '../features/email/design-engine/blueprint.ts'
import { brandArchiveSchema } from '../features/figma-design/archive.ts'
import { gatePlanFromDocument } from '../features/figma-design/clone-plan-adapter.ts'
import {
  categoryMapSchema,
  clonePlanEvidenceSchema
} from '../features/figma-design/clone-plan-gates.ts'
import { runCloneFixture } from '../features/figma-design/clone-harness.ts'
import { CloneStages } from '../features/figma-design/clone-loop.ts'
import { imageDigest } from '../features/figma-design/clone-quality.ts'
import {
  baselineSectionReviewSchema,
  baselineWholeReviewSchema
} from '../features/figma-design/clone-baseline-review-schema.ts'

const fixtureSchema = z.strictObject({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
  title: z.string().min(1).max(300),
  tenantId: z.uuid(),
  referenceId: z.uuid(),
  jobSnapshot: z.string().optional(),
  reference: z.string().optional(),
  blueprint: z.string().optional(),
  render: z.string().optional(),
  categoryMap: z.string().optional(),
  factsSnapshot: z.string().optional(),
  evidence: z.string().optional(),
  previousReport: z.string().optional(),
  designerFamily: z
    .enum(['claude', 'gemini', 'openai', 'unknown'])
    .default('unknown'),
  blockedReasons: z.array(z.string().max(1000)).default([]),
  sections: z
    .array(
      z.object({
        sectionId: z.string(),
        distinctiveDetails: z.array(z.string()),
        masks: z
          .array(
            z.object({
              x: z.number(),
              y: z.number(),
              width: z.number().positive(),
              height: z.number().positive()
            })
          )
          .default([]),
        masksVerified: z.boolean().default(false)
      })
    )
    .default([]),
  checklist: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        sections: z.array(z.string()),
        detail: z.string(),
        codeGates: z.array(z.enum(['G1', 'G2', 'G3', 'G9'])).optional(),
        gateReasonIncludes: z.array(z.string()).optional()
      })
    )
    .min(1)
})
const manifestSchema = z.strictObject({
  fixtures: z.array(fixtureSchema).min(1).max(10)
})
const json = async (path) => JSON.parse(await readFile(path, 'utf8'))
const exists = async (path) => {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}
const persist = async (path, data) =>
  writeFile(path, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 })
const image = (b) => ({ mediaType: 'image/png', base64: b.toString('base64') })

/** Existing authenticated owner flow. Never schedules, pushes, or changes budgets. */
export async function captureCurrentFlow(
  fixture,
  directory,
  {
    appUrl,
    cookie,
    db,
    now = Date.now,
    pause = (ms) => new Promise((r) => setTimeout(r, ms)),
    fetcher = fetch
  }
) {
  const base = new URL(appUrl)
  if (base.protocol !== 'https:' || base.username || base.password)
    throw Error('Live fixture needs an HTTPS GROS app URL')
  const me = await fetcher(new URL('/api/v1/me?surface=client', base), {
    headers: { cookie },
    redirect: 'error',
    signal: AbortSignal.timeout(30000)
  })
  if (!me.ok) throw Error('Fixture owner session is unavailable')
  const session = await me.json()
  if (
    !session.ok ||
    session.data?.kind !== 'client' ||
    session.data.tenantRole !== 'owner' ||
    session.data.tenantId !== fixture.tenantId
  )
    throw Error('Fixture owner session belongs to another workspace')
  const journalPath = join(directory, 'capture-intent.json')
  let state = (await exists(journalPath))
    ? await json(journalPath)
    : {
        referenceId: fixture.referenceId,
        tenantId: fixture.tenantId,
        request: randomUUID(),
        startedAt: new Date().toISOString(),
        campaignId: null
      }
  if (
    state.referenceId !== fixture.referenceId ||
    state.tenantId !== fixture.tenantId
  )
    throw Error('Fixture capture identity changed')
  const call = async (op, input) => {
    const r = await fetcher(new URL('/api/v1/reference-campaigns', base), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: base.origin,
        cookie
      },
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      body: JSON.stringify({ op, input })
    })
    if (!r.ok) throw Error('Current GROS flow returned HTTP ' + r.status)
    const value = await r.json()
    if (value.error || !value.campaign)
      throw Error('Current GROS flow did not return a campaign')
    return value.campaign
  }
  if (!state.campaignId) {
    if (state.dispatchStarted)
      throw Error(
        'Capture start outcome unknown; reconcile the saved request ID before retrying'
      )
    state.dispatchStarted = true
    await persist(journalPath, state)
    const campaign = await call('start', {
      reference: fixture.referenceId,
      request: state.request
    })
    state.campaignId = campaign.id
    await persist(journalPath, state)
  }
  const until = now() + 15 * 60000
  while (now() < until) {
    const read = await db
      .from('figma_design_jobs')
      .select('*')
      .eq('tenant_id', fixture.tenantId)
      .eq('consumer_kind', 'reference_campaign')
      .eq('consumer_id', state.campaignId)
      .order('consumer_revision', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (read.error) throw Error('Fixture job read failed')
    if (read.data && ['ready', 'failed', 'unknown'].includes(read.data.state)) {
      await persist(join(directory, 'job.json'), read.data)
      let rendered = null
      const path = read.data.result?.artifacts?.desktopPath
      if (
        path &&
        path.startsWith(fixture.tenantId + '/' + read.data.id + '/')
      ) {
        const blob = await db.storage.from('figma-designs').download(path)
        if (blob.error || !blob.data)
          throw Error('Saved Figma PNG is unavailable')
        rendered = Buffer.from(await blob.data.arrayBuffer())
      }
      // End-to-end costs require planner + designer + transport receipts. Never call a partial ledger sum the email's total.
      const capture = {
        mode: 'live',
        durationMs: now() - Date.parse(state.startedAt),
        costMicro: null,
        billingComplete: false
      }
      return { job: read.data, rendered, capture }
    }
    await call('read', state.campaignId)
    await pause(15000)
  }
  throw Error(
    'Fixture capture deadline reached; resume the saved campaign without starting another design'
  )
}
export async function runHarness(
  manifestPath,
  output,
  { live = false, review = false, env = process.env } = {}
) {
  const manifest = manifestSchema.parse(await json(manifestPath)),
    root = dirname(resolve(manifestPath))
  const at = (path) => resolve(root, path)
  if (live || review)
    for (const key of ['NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'])
      if (!env[key])
        throw Error(
          'Fixture capture/review requires ' +
            key +
            ' in the secure environment'
        )
  if (live && (!env.GROS_SESSION_COOKIE || !env.GROS_APP_URL))
    throw Error(
      'Live capture requires the intended owner session and GROS app URL'
    )
  const db =
    live || review
      ? createClient(
          env.NEXT_PUBLIC_SUPABASE_URL,
          env.SUPABASE_SERVICE_ROLE_KEY,
          { auth: { persistSession: false, autoRefreshToken: false } }
        )
      : null
  if (review && (!env.GEMINI_API_KEY || env.AI_DEFAULT_PROVIDER === 'fake'))
    throw Error(
      'Real Gemini review credentials required; no fake verdict is accepted'
    )
  let aiRuntime = null
  if (review) {
    const [
      { runAi },
      { SupabaseBudgetLedger },
      { SupabaseMemoryStore, SupabaseRunLog },
      { reviewBaselineSection, reviewBaselineWhole }
    ] = await Promise.all([
      import('../features/ai/run.ts'),
      import('../features/ai/budget-ledger.ts'),
      import('../features/agents/supabase-stores.ts'),
      import('../features/figma-design/clone-baseline-review.ts')
    ])
    aiRuntime = {
      runAi,
      reviewBaselineSection,
      reviewBaselineWhole,
      ledger: new SupabaseBudgetLedger(db),
      memory: new SupabaseMemoryStore(db),
      log: new SupabaseRunLog(db)
    }
  }
  await mkdir(output, { recursive: true, mode: 0o700 })
  const summaries = []
  for (const f of manifest.fixtures) {
    const directory = join(output, f.id)
    await mkdir(directory, { recursive: true, mode: 0o700 })
    const blocked = [...f.blockedReasons]
    let job = null,
      rendered = f.render ? await readFile(at(f.render)) : null,
      capture = {
        mode: 'historical',
        durationMs: null,
        costMicro: null,
        billingComplete: false
      }
    if (live) {
      try {
        const result = await captureCurrentFlow(f, directory, {
          appUrl: env.GROS_APP_URL,
          cookie: env.GROS_SESSION_COOKIE,
          db
        })
        job = result.job
        rendered = result.rendered
        capture = result.capture
      } catch {
        blocked.push(
          'Live capture unresolved. Reconcile capture-intent.json and the saved GROS job before retrying.'
        )
      }
    } else if (f.jobSnapshot) {
      const saved = await json(at(f.jobSnapshot))
      job = saved.job ?? saved
    }
    if (
      job &&
      (job.consumer_kind !== 'reference_campaign' ||
        job.tenant_id !== f.tenantId ||
        job.request?.referenceId !== f.referenceId)
    )
      throw Error('Saved fixture job belongs to another brand/reference')
    const archive = job?.request?.archive
      ? brandArchiveSchema.parse(job.request.archive)
      : null
    const reference = f.reference
      ? await readFile(at(f.reference))
      : job?.request?.referenceImage?.base64
        ? Buffer.from(job.request.referenceImage.base64, 'base64')
        : null
    const blueprint = f.blueprint
      ? blueprintSchema.parse(await json(at(f.blueprint)))
      : job?.request?.swap?.source
        ? blueprintSchema.parse(job.request.swap.source)
        : null
    const document =
      job?.request?.document ?? job?.request?.cloneRejectedDocument ?? null
    const categories = f.categoryMap
      ? categoryMapSchema.parse(await json(at(f.categoryMap)))
      : null
    const evidence = f.evidence
      ? clonePlanEvidenceSchema.parse(await json(at(f.evidence)))
      : null
    const factsSnapshot = f.factsSnapshot
      ? await json(at(f.factsSnapshot))
      : null
    if (factsSnapshot && factsSnapshot.tenantId !== f.tenantId)
      throw Error('Facts belong to another fixture tenant')
    if (factsSnapshot)
      await persist(join(directory, 'facts-evidence.json'), factsSnapshot)
    const products = z
      .array(
        z.object({
          id: z.string(),
          title: z.string(),
          price_minor: z.int().nonnegative(),
          compare_at_minor: z.int().nullable().optional(),
          featurable: z.boolean().optional(),
          retired_at: z.string().nullable().optional()
        })
      )
      .parse(factsSnapshot?.catalog ?? archive?.knowledge?.catalog ?? [])
    const rules = job?.request?.exactInputs?.rules ?? {}
    const facts = {
      tenantId: f.tenantId,
      products: products.map((p) => ({
        id: p.id,
        title: p.title,
        priceMinor: p.price_minor,
        compareAtMinor: p.compare_at_minor ?? null,
        active: !p.retired_at && p.featurable !== false
      })),
      offer:
        (factsSnapshot?.offer ?? rules.offer)
          ? {
              ...z
                .object({
                  percent: z.number().min(0).max(100),
                  code: z.string().min(1)
                })
                .parse(factsSnapshot?.offer ?? rules.offer),
              productIds: rules.allowedProductIds ?? null,
              automatic: false
            }
          : null,
      approvedClaims: [],
      categories,
      evidence
    }
    if (job?.state !== 'ready')
      blocked.push('No completed native job is available for this fixture.')
    const gatePlan =
      document && archive
        ? gatePlanFromDocument(document, archive, facts)
        : null
    let costs = 0,
      costKnown = true,
      reviewer
    if (aiRuntime && job && reference && rendered) {
      const fingerprint = imageDigest(
        Buffer.from(
          JSON.stringify({
            reference: imageDigest(reference),
            render: imageDigest(rendered),
            document,
            sections: f.sections
          })
        )
      )
      const checkpointPath = join(directory, 'review-checkpoint.json')
      const accountingPath = join(directory, 'review-accounting.json')
      const savedAccounting = (await exists(accountingPath))
        ? await json(accountingPath)
        : null
      const accounting =
        savedAccounting?.fingerprint === fingerprint
          ? savedAccounting
          : { fingerprint, calls: [] }
      costs = accounting.calls.reduce((n, c) => n + (c.costMicro ?? 0), 0)
      costKnown = accounting.calls.every(
        (c) => c.settled && c.costMicro !== null
      )
      const checkpoints = new CloneStages(
        fingerprint,
        (await exists(checkpointPath)) ? await json(checkpointPath) : null,
        (state) => persist(checkpointPath, state)
      )
      const context = {
        tenantId: f.tenantId,
        industry: null,
        callerKey: 'clone-baseline:' + f.id,
        memory: aiRuntime.memory,
        log: aiRuntime.log,
        ai: async (call) => {
          const receipt = {
            key: call.callerKey,
            settled: false,
            costMicro: null
          }
          accounting.calls.push(receipt)
          await persist(accountingPath, accounting)
          const result = await aiRuntime.runAi(
            {
              ...call,
              budgetGroup: { kind: 'reference-email', id: job.consumer_id }
            },
            {
              ledger: aiRuntime.ledger,
              env: { ...env, AI_V2_PROVIDER: 'gemini' },
              timeoutMs: 75000
            }
          )
          receipt.costMicro = result.costMicro ?? null
          receipt.settled = result.settled === true
          await persist(accountingPath, accounting)
          costs = accounting.calls.reduce((n, c) => n + (c.costMicro ?? 0), 0)
          costKnown = accounting.calls.every(
            (c) => c.settled && c.costMicro !== null
          )
          return result
        }
      }
      reviewer = {
        section: (input) =>
          checkpoints.run(
            'section:' + input.sectionId,
            {
              reference: imageDigest(input.reference),
              render: imageDigest(input.render),
              ssim: input.ssim,
              masked: input.masked,
              details: input.details
            },
            baselineSectionReviewSchema,
            () =>
              aiRuntime.reviewBaselineSection(
                {
                  section_index: input.index,
                  images: [
                    input.reference,
                    input.render,
                    input.sideBySide,
                    input.heatmap
                  ].map(image),
                  distinctive_details: input.details,
                  evidence: {
                    MATCHES: [],
                    EDGE_MATCH: null,
                    SSIM: input.masked ? input.ssim : null,
                    UNMASKED_DIAGNOSTIC: input.ssim,
                    ELEMENT_TO_LAYER: {},
                    BUILD_NOTES: [],
                    PLANNER_GAPS: blocked
                  }
                },
                context
              )
          ),
        whole: async (input) =>
          checkpoints.run(
            'whole',
            {
              reference: imageDigest(input.reference),
              render: imageDigest(input.render),
              indices: input.indices
            },
            baselineWholeReviewSchema,
            async () =>
              aiRuntime.reviewBaselineWhole(
                {
                  section_indices: input.indices,
                  images: [
                    await sharp(input.reference)
                      .resize({ width: 300 })
                      .png()
                      .toBuffer(),
                    await sharp(input.render)
                      .resize({ width: 300 })
                      .png()
                      .toBuffer(),
                    input.reference,
                    input.render
                  ].map(image)
                },
                context
              )
          ),
        costMicro: () => (costKnown ? costs : null)
      }
    }
    const fixture = {
      ...f,
      reference,
      blueprint,
      rendered,
      planner: document,
      html: job?.result?.draft?.html ?? null,
      gatePlan,
      facts,
      capture,
      blocked
    }
    const previous = f.previousReport
      ? { run: f.previousReport, report: await json(at(f.previousReport)) }
      : undefined
    const report = await runCloneFixture(fixture, directory, reviewer, previous)
    summaries.push({
      fixtureId: f.id,
      status: report.status,
      sections: report.sections.map((s) => ({
        id: s.sectionId,
        ssim: s.ssim,
        status: s.status
      })),
      gates: ['G1', 'G2', 'G3', 'G9'].map((g) => ({
        gate: g,
        status: report.gates
          ? report.gates.some((f) => f.gate === g)
            ? 'FAIL'
            : 'PASS'
          : 'UNVERIFIED'
      })),
      capture: report.capture,
      checklist: report.checklist,
      blocked: report.blocked
    })
  }
  await persist(join(output, 'summary.json'), summaries)
  return summaries
}
if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  const args = process.argv.slice(2),
    flags = new Set(args.filter((a) => a.startsWith('--'))),
    positional = args.filter((a) => !a.startsWith('--'))
  if (
    positional.length !== 2 ||
    [...flags].some((f) => !['--live', '--review'].includes(f))
  )
    throw Error(
      'Usage: node --experimental-transform-types --conditions=react-server --import ./scripts/ts-register.mjs scripts/clone-harness.mjs <private-manifest.json> <private-output-directory> [--live] [--review]'
    )
  const summaries = await runHarness(
    resolve(positional[0]),
    resolve(positional[1]),
    { live: flags.has('--live'), review: flags.has('--review') }
  )
  console.log(
    JSON.stringify(
      summaries.map((s) => ({
        fixtureId: s.fixtureId,
        status: s.status,
        sections: s.sections.length,
        gates: s.gates
      }))
    )
  )
}
