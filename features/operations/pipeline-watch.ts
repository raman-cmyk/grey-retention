import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import {
  modelsInUseNow,
  retirementWatch,
  type RetirementLine
} from '@/features/ai/retirement-watch'

/**
 * OPS-WATCH-001: the pipeline watchdog. In December 2026 two background
 * pipelines broke silently for weeks: every inbox label call failed because
 * its AI model had been shut down (HTTP 404), and every inbox poll re-read
 * one old email so no new competitor email arrived. Each run still
 * "succeeded", so nobody was told. This reads plain facts from the
 * database and says, in plain words, what looks broken. It never reads
 * email content, brand names or customer data: its answer is posted to a
 * public GitHub issue.
 */

export type Severity = 'alarm' | 'warn'

export type Problem = {
  /** Stable key, so an alert is not repeated while it stays the same. */
  key: string
  severity: Severity
  title: string
  detail: string
}

export type WatchReport = {
  ok: boolean
  checkedAt: string
  problems: Problem[]
}

export type PollFact = {
  status: string
  finishedAt: string | null
  errorCode: string | null
  recorded: number
  duplicates: number
  more: boolean
}

export type AgentFact = { agent: string; verdict: string; detail: string }

export type PipelineFacts = {
  /** Latest inbox polls, newest first. */
  polls: PollFact[]
  /** Agent runs of the last 24 hours. */
  agentRuns: AgentFact[]
  /** Brand-assigned inbox emails still unlabelled a day after arriving. */
  unlabelledOld: number
  /** Jobs that gave up for good in the last 24 hours, by kind. */
  deadJobs: Record<string, number>
  /** What the model retirement watch says today. */
  retirements: RetirementLine[]
}

export const watchLimits = {
  /** The sweep is set for every 30 minutes; this long without one is wrong. */
  sweepStaleHours: 6,
  /** This many polls in a row that only re-read old mail means stuck. */
  stuckPolls: 3,
  /** An agent failing at least this often with no success is broken. */
  agentFailures: 5,
  /** The daily AI budget stopping work this often is worth a warning. */
  capStops: 10
}

const hours = (ms: number) => Math.round(ms / 3_600_000)

/** Plain words for the failure codes runAgent records. */
function failureWords(detail: string) {
  if (/http_404/.test(detail))
    return 'the AI model it uses no longer exists at the provider (HTTP 404). Move it to a current model in lib/providers/gemini-pricing.ts and record the shutdown in lib/providers/model-retirements.ts.'
  if (/http_40[13]|auth/.test(detail))
    return 'the AI provider refuses the key (HTTP 401/403). Check the API key and billing.'
  if (/http_429|quota/.test(detail))
    return 'the AI provider is rate-limiting or out of quota (HTTP 429).'
  if (/http_5\d\d|unavailable|timeout/.test(detail))
    return 'the AI provider is down or timing out.'
  if (/rejected_request/.test(detail))
    return 'the AI provider rejects every request.'
  return `every call fails (${detail.slice(0, 60)}).`
}

/** What looks broken, from facts alone (no I/O, so it is easy to test). */
export function assessPipelines(facts: PipelineFacts, now: Date): WatchReport {
  const problems: Problem[] = []
  const at = now.getTime()

  // 1. The scheduled sweep (it runs the inbox poll every time).
  const lastPoll = facts.polls.find((p) => p.finishedAt)
  const sinceMs = lastPoll?.finishedAt
    ? at - Date.parse(lastPoll.finishedAt)
    : Number.POSITIVE_INFINITY
  if (sinceMs > watchLimits.sweepStaleHours * 3_600_000)
    problems.push({
      key: 'sweep_stale',
      severity: 'alarm',
      title: 'The scheduled sweep is not running',
      detail: lastPoll?.finishedAt
        ? `The last inbox check finished ${hours(sinceMs)} hours ago; it should run every 30 minutes. New competitor emails, labels and campaign jobs wait until it runs. Check the "Scheduled jobs" workflow and the external cron.`
        : 'No inbox check has ever finished. Check the "Scheduled jobs" workflow, CRON_SECRET and SCHEDULED_JOBS_ENABLED.'
    })

  // 2. The inbox: stuck re-reading old mail, or failing.
  const recent = facts.polls.slice(0, watchLimits.stuckPolls)
  if (
    recent.length === watchLimits.stuckPolls &&
    recent.every(
      (p) =>
        p.status === 'succeeded' &&
        p.recorded === 0 &&
        p.duplicates > 0 &&
        p.more
    )
  )
    problems.push({
      key: 'inbox_stuck',
      severity: 'alarm',
      title: 'The inbox is stuck re-reading old emails',
      detail: `The last ${recent.length} inbox checks each found only emails already stored and said more were waiting, so newer approved competitor emails never arrive. See features/competitors/inbox/worker.ts and observer-transport.ts.`
    })
  if (
    recent.length === watchLimits.stuckPolls &&
    recent.every(
      (p) =>
        p.status === 'failed' || (p.status === 'retry_wait' && !!p.errorCode)
    )
  )
    problems.push({
      key: 'inbox_failing',
      severity: 'alarm',
      title: 'The inbox check keeps failing',
      detail: `The last ${recent.length} inbox checks failed (latest code: ${recent[0].errorCode ?? recent[0].status}).`
    })

  // 3. AI agents that fail every call.
  const byAgent = new Map<
    string,
    { ok: number; failed: number; details: Map<string, number> }
  >()
  let capStops = 0
  for (const r of facts.agentRuns) {
    if (r.detail === 'cap_reached') {
      capStops++
      continue
    }
    const a = byAgent.get(r.agent) ?? {
      ok: 0,
      failed: 0,
      details: new Map<string, number>()
    }
    if (r.verdict === 'ok') a.ok++
    else if (r.verdict === 'failed') {
      a.failed++
      a.details.set(r.detail, (a.details.get(r.detail) ?? 0) + 1)
    }
    byAgent.set(r.agent, a)
  }
  for (const [agent, a] of [...byAgent].sort(([x], [y]) =>
    x.localeCompare(y)
  )) {
    if (a.ok > 0 || a.failed < watchLimits.agentFailures) continue
    const top = [...a.details].sort((x, y) => y[1] - x[1])[0]?.[0] ?? ''
    problems.push({
      key: `agent_failing:${agent}:${top.split(':').slice(0, 2).join(':')}`,
      severity: 'alarm',
      title: `AI agent "${agent}" fails every call`,
      detail: `${a.failed} calls in the last 24 hours, none succeeded: ${failureWords(top)}`
    })
  }
  if (capStops >= watchLimits.capStops)
    problems.push({
      key: 'ai_budget_cap',
      severity: 'warn',
      title: 'The daily AI budget is stopping work',
      detail: `${capStops} AI calls in the last 24 hours were stopped by the platform's daily budget (GEM-003). Work waits until tomorrow; raise the budget if this is normal load.`
    })

  // 4. Competitor emails waiting too long for labels.
  if (facts.unlabelledOld > 0)
    problems.push({
      key: 'labels_waiting',
      severity: 'alarm',
      title: 'Competitor emails are not being labelled',
      detail: `${facts.unlabelledOld} competitor email${facts.unlabelledOld === 1 ? ' has' : 's have'} waited more than a day for labels. Steal-a-design and niche matching only use labelled emails.`
    })

  // 5. Jobs that gave up for good.
  const dead = Object.entries(facts.deadJobs)
    .filter(([, n]) => n > 0)
    .sort(([x], [y]) => x.localeCompare(y))
  if (dead.length)
    problems.push({
      key: `jobs_dead:${dead.map(([k]) => k).join(',')}`,
      severity: 'warn',
      title: 'Background jobs gave up',
      detail: `In the last 24 hours: ${dead.map(([k, n]) => `${k} × ${n}`).join(', ')}. These are not retried again by themselves.`
    })

  // 6. Models shutting down (the existing retirement watch).
  for (const line of facts.retirements) {
    if (line.state === 'ok') continue
    problems.push({
      key: `model_${line.state}:${line.name}`,
      severity:
        line.state === 'retired' || line.state === 'unpriced'
          ? 'alarm'
          : 'warn',
      title:
        line.state === 'soon'
          ? `AI model ${line.name} shuts down soon`
          : line.state === 'retired'
            ? `AI model ${line.name} is shut down`
            : line.state === 'unpriced'
              ? `A setting names an unknown AI model (${line.name})`
              : `AI model ${line.name}: shutdown date not checked`,
      detail: line.detail
    })
  }

  return { ok: problems.length === 0, checkedAt: now.toISOString(), problems }
}

type Db = SupabaseClient<Database>

const num = (v: unknown) => (typeof v === 'number' ? v : Number(v) || 0)

/** Reads the facts. Counts and codes only; no content or names. */
export async function readPipelineFacts(
  db: Db,
  now: Date,
  env: NodeJS.ProcessEnv = process.env
): Promise<PipelineFacts> {
  const dayAgo = new Date(now.getTime() - 86_400_000).toISOString()
  const [polls, runs, unlabelled, dead] = await Promise.all([
    db
      .from('platform_jobs')
      .select('status,finished_at,last_error_code,result')
      .eq('kind', 'inbox.poll')
      .order('created_at', { ascending: false })
      .limit(6),
    db
      .from('agent_runs')
      .select('agent,verdict,detail')
      .gte('created_at', dayAgo)
      .limit(5000),
    db
      .from('inbox_messages')
      .select('id', { count: 'exact', head: true })
      .eq('state', 'assigned')
      .is('labelled_at', null)
      .lt('created_at', dayAgo),
    db
      .from('platform_jobs')
      .select('kind')
      .eq('status', 'failed')
      .gte('finished_at', dayAgo)
      .limit(5000)
  ])
  for (const r of [polls, runs, unlabelled, dead])
    if (r.error) throw new Error('pipeline_watch_read_failed')
  const deadJobs: Record<string, number> = {}
  for (const j of (dead.data ?? []) as { kind: string }[])
    deadJobs[j.kind] = (deadJobs[j.kind] ?? 0) + 1
  return {
    polls: ((polls.data ?? []) as Record<string, unknown>[]).map((p) => {
      const result = (p.result ?? {}) as Record<string, unknown>
      return {
        status: String(p.status ?? ''),
        finishedAt: (p.finished_at as string | null) ?? null,
        errorCode: (p.last_error_code as string | null) ?? null,
        recorded: num(result.recorded),
        duplicates: num(result.duplicates),
        more: result.more === true
      }
    }),
    agentRuns: ((runs.data ?? []) as Record<string, unknown>[]).map((r) => ({
      agent: String(r.agent ?? ''),
      verdict: String(r.verdict ?? ''),
      // Codes only: anything else is dropped, so free text can never
      // reach the public issue.
      detail:
        typeof r.detail === 'string'
          ? r.detail.replace(/[^a-z0-9_:.-]/gi, '').slice(0, 120)
          : ''
    })),
    unlabelledOld: unlabelled.count ?? 0,
    deadJobs,
    retirements: retirementWatch(
      modelsInUseNow(env),
      now.toISOString().slice(0, 10)
    )
  }
}

/** The whole check, for the route. */
export async function watchPipelines(db: Db, now = new Date()) {
  return assessPipelines(await readPipelineFacts(db, now), now)
}
