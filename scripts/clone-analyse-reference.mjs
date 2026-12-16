import { readFile, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { cloneV2Config } from '../features/figma-design/clone-v2.ts'
import { imageDigest } from '../features/figma-design/clone-quality.ts'
import { CloneStages } from '../features/figma-design/clone-loop.ts'
import {
  detectedSectionSchema,
  cloneMeasurementVersion
} from '../features/figma-design/clone-detection.ts'
import {
  measurementOverlay,
  verifyMeasuredReference
} from '../features/figma-design/clone-measure-reference.ts'
const json = async (path) => JSON.parse(await readFile(path, 'utf8'))
const save = (path, value) =>
  writeFile(
    path,
    typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n',
    { mode: 0o600 }
  )

/** Explicit, metered Gemini execution on an existing GROS job, separate from unbilled raster measurement. */
export async function runReferenceAnalysis(
  snapshotPath,
  directory,
  env = process.env
) {
  for (const key of [
    'NEXT_PUBLIC_SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'GEMINI_API_KEY'
  ])
    if (!env[key]) throw Error('Secure analysis environment is missing ' + key)
  if (env.AI_DEFAULT_PROVIDER === 'fake')
    throw Error('A fake provider cannot analyse a real fixture')
  const snapshot = await json(snapshotPath),
    saved = snapshot.job ?? snapshot
  if (!cloneV2Config(saved.tenant_id, env))
    throw Error('clone_v2 is not enabled for the selected diagnostic tenant')
  const db = createClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
  const read = await db
    .from('figma_design_jobs')
    .select('*')
    .eq('id', saved.id)
    .eq('tenant_id', saved.tenant_id)
    .eq('actor_id', saved.actor_id)
    .maybeSingle()
  if (read.error || !read.data || read.data.request?.intent !== 'exact-clone')
    throw Error('Authoritative GROS source job is unavailable')
  const job = read.data
  if (job.consumer_kind !== 'reference_campaign')
    throw Error(
      'Diagnostic analysis requires a reference campaign budget identity'
    )
  const [membership, profile, tenant] = await Promise.all([
    db
      .from('tenant_memberships')
      .select('role,status')
      .eq('tenant_id', job.tenant_id)
      .eq('profile_id', job.actor_id)
      .maybeSingle(),
    db.from('profiles').select('status').eq('id', job.actor_id).maybeSingle(),
    db.from('tenants').select('status').eq('id', job.tenant_id).maybeSingle()
  ])
  if (
    membership.error ||
    profile.error ||
    tenant.error ||
    membership.data?.status !== 'active' ||
    !['owner', 'admin'].includes(membership.data.role) ||
    profile.data?.status !== 'active' ||
    tenant.data?.status !== 'active'
  )
    throw Error('The fixture actor no longer has brand design access')
  const summary = await json(join(directory, 'measurement-summary.json'))
  if (
    imageDigest(Buffer.from(job.request.referenceImage.base64, 'base64')) !==
    summary.sourceDigest
  )
    throw Error('Measured pixels do not match the live GROS source job')
  const sections = []
  for (const row of summary.sections) {
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(row.id))
      throw Error('Invalid measured region identifier')
    const data = await json(join(directory, row.id + '.json')),
      png = await readFile(join(directory, row.id + '.png')),
      measurement = detectedSectionSchema.parse(data.measurement)
    if (
      measurement.section_id !== row.id ||
      measurement.source_digest !== imageDigest(png)
    )
      throw Error('Measurement source digest changed')
    sections.push({
      index: data.index,
      id: row.id,
      box: data.box,
      png,
      measurement
    })
  }
  const verified = await verifyMeasuredReference(
    Buffer.from(job.request.referenceImage.base64, 'base64'),
    job.request.swap.source,
    sections
  )
  const [
    { analyseMeasuredReference, measuredReferenceAnalyst },
    { SupabaseBudgetLedger },
    { SupabaseMemoryStore, SupabaseRunLog },
    { runAi }
  ] = await Promise.all([
    import('../features/figma-design/clone-reference-analysis.ts'),
    import('../features/ai/budget-ledger.ts'),
    import('../features/agents/supabase-stores.ts'),
    import('../features/ai/run.ts')
  ])
  const memory = new SupabaseMemoryStore(db),
    edit = await memory.promptEdit(measuredReferenceAnalyst.name)
  const fingerprint = imageDigest(
    Buffer.from(
      JSON.stringify({
        source: summary.sourceDigest,
        version: cloneMeasurementVersion,
        promptEdit: edit,
        measurements: sections.map((s) => s.measurement)
      })
    )
  )
  const checkpointPath = join(directory, 'analyst-checkpoint.json')
  let previous = null
  try {
    previous = await json(checkpointPath)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  if (previous && previous.fingerprint !== fingerprint)
    throw Error(
      'Analysis inputs or prompt edit changed; preserve the previous run and choose a new run directory'
    )
  const stages = new CloneStages(fingerprint, previous, (state) =>
    save(checkpointPath, state)
  )
  const ledger = new SupabaseBudgetLedger(db),
    log = new SupabaseRunLog(db)
  const accountingPath = join(directory, 'analyst-accounting.json')
  let accounting = []
  try {
    accounting = await json(accountingPath)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  let accountingSaving = Promise.resolve()
  const persistAccounting = () => {
    const snapshot = JSON.stringify(accounting, null, 2) + '\n'
    accountingSaving = accountingSaving.then(() =>
      save(accountingPath, snapshot)
    )
    return accountingSaving
  }
  const completed = new Map()
  let failure
  try {
    await analyseMeasuredReference(
      sections,
      {
        tenantId: job.tenant_id,
        industry: null,
        callerKey: 'clone-analysis:' + job.id,
        memory: {
          rulesFor: (input) => memory.rulesFor(input),
          brandBook: (id) => memory.brandBook(id),
          promptEdit: async (key) =>
            key === measuredReferenceAnalyst.name
              ? edit
              : memory.promptEdit(key)
        },
        log,
        ai: async (call) => {
          const receipt = {
            key: call.callerKey,
            started: true,
            settled: false,
            costMicro: null
          }
          accounting.push(receipt)
          await persistAccounting()
          const result = await runAi(
            {
              ...call,
              budgetGroup: { kind: 'reference-email', id: job.consumer_id }
            },
            {
              ledger,
              env: { ...env, AI_V2_PROVIDER: 'gemini' },
              timeoutMs: 75000
            }
          )
          receipt.settled = result.settled === true
          receipt.costMicro = result.costMicro ?? null
          await persistAccounting()
          return result
        }
      },
      stages,
      {
        save: async (section, result) => {
          await save(join(directory, section.id + '.analysis.json'), result)
          await save(
            join(directory, section.id + '.overlay.svg'),
            measurementOverlay(section, result.analysis)
          )
          completed.set(section.id, result)
        }
      }
    )
  } catch (error) {
    failure = error
  }
  const results = sections.flatMap((section) =>
    completed.has(section.id)
      ? [{ id: section.id, result: completed.get(section.id) }]
      : []
  )
  const report = {
    sourceDigest: summary.sourceDigest,
    provider: 'gemini',
    geometryCertified: verified.geometryCertified,
    coverageCertified: false,
    complete: !failure,
    sections: results.map(({ id, result: r }) => ({
      id,
      status: r.status,
      reasons: r.reasons,
      missed: r.analysis.missed.length
    })),
    costMicro: accounting.every((r) => r.settled && r.costMicro !== null)
      ? accounting.reduce((n, r) => n + r.costMicro, 0)
      : null
  }
  await save(join(directory, 'analysis-summary.json'), report)
  if (failure) throw failure
  const html = await readFile(join(directory, 'index.html'), 'utf8')
  await save(
    join(directory, 'index.html'),
    html.replace(
      'Semantic roles await the independent Gemini Analyst.',
      'Gemini semantic roles and measured-word runs are saved; unresolved items remain flagged in analysis-summary.json.'
    )
  )
  return report
}
if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  const [snapshot, directory] = process.argv.slice(2)
  if (!snapshot || !directory)
    throw Error(
      'Usage: node --experimental-transform-types --conditions=react-server --import ./scripts/ts-register.mjs scripts/clone-analyse-reference.mjs <private-gros-snapshot.json> <measured-output-directory>'
    )
  const result = await runReferenceAnalysis(
    resolve(snapshot),
    resolve(directory)
  )
  console.log(
    JSON.stringify({
      provider: result.provider,
      sections: result.sections.length,
      coverageCertified: false,
      costMicro: result.costMicro
    })
  )
}
