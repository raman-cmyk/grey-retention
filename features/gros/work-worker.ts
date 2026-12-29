import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'
import { klaviyoWritesUnlocked } from '@/lib/env/server'
import { connectedMcp } from './mcp-connection'
import { checkedWork } from './work-contract'
import { ownerDeliveryWords } from './owner-words'
import { workRpc, workCheckpointSchema } from './work-store'
import {
  checkDraftStep,
  resolveDraftReferences,
  type DraftStep
} from '@/lib/providers/klaviyo/mcp-policy'
import { SupabaseOfferSource } from '@/features/offers/source'
import { ownStoreSource } from '@/features/onboarding/store-source'
import { checkCopy } from '@/features/copy-qa/check'
import { hardProblems } from '@/features/email-build/hard-checks'
import { footerProblems } from '@/features/klaviyo-push/html'
import type { KlaviyoMcpClient } from '@/lib/providers/klaviyo/mcp'

export const draftCreationEnabled = () =>
  klaviyoWritesUnlocked() &&
  process.env.KLAVIYO_MODE === 'live' &&
  process.env.KLAVIYO_DRAFT_PUSH === 'live'
const claimSchema = z.object({
  id: z.uuid(),
  tenant: z.uuid(),
  proposal: z.unknown(),
  checkpoint: z.unknown(),
  lease: z.uuid()
})
export function createdObjectId(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const v = value as Record<string, unknown>
  for (const key of [
    'id',
    'campaign_id',
    'template_id',
    'segment_id',
    'flow_id',
    'form_id'
  ])
    if (typeof v[key] === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(v[key]))
      return v[key]
  for (const key of [
    'data',
    'result',
    'campaign',
    'template',
    'flow',
    'segment',
    'form'
  ]) {
    const id = createdObjectId(v[key])
    if (id) return id
  }
  return null
}
export async function workPreflight(
  db: SupabaseClient<Database>,
  tenant: string,
  steps: DraftStep[],
  /** The saved work, to read what the owner said in its conversation. */
  work?: string
) {
  if (steps.every((step) => step.tool === 'create_or_update_segment')) {
    for (const step of steps) checkDraftStep(step)
    return
  }
  const [store, offers, said] = await Promise.all([
    ownStoreSource(db).read(tenant),
    new SupabaseOfferSource(db).offers(tenant),
    work ? ownerDeliveryWords(db, tenant, work).catch(() => '') : ''
  ])
  if (store.sample || !offers)
    throw new Error(
      'Real brand facts and offer limits must be available before draft creation.'
    )
  const strings: string[] = []
  const htmls: string[] = []
  const collect = (value: unknown, key = '') => {
    if (typeof value === 'string') {
      strings.push(value)
      if (key === 'html') htmls.push(value)
      return
    }
    if (Array.isArray(value)) value.forEach((v) => collect(v, key))
    else if (value && typeof value === 'object')
      Object.entries(value).forEach(([k, v]) => collect(v, k))
  }
  for (const step of steps) {
    const args = checkDraftStep(step)
    collect(args)
    if (
      ['create_email_template', 'create_or_update_dnd_email_template'].includes(
        step.tool
      )
    ) {
      const issues = footerProblems(JSON.stringify(args))
      if (issues.length) throw new Error(issues.join(' '))
    }
  }
  const qa = checkCopy({
    draft: {
      subject: '',
      preview: '',
      blocks: strings.map((text, i) => ({ id: String(i), text }))
    },
    facts: store.facts,
    maxDiscountPercent: offers.maxDiscountPercent,
    codes: offers.codes,
    productNames: store.products.map((p) => p.title),
    sendAt: new Date().toISOString(),
    ...(said ? { ownerDelivery: said } : {})
  })
  if (!qa.pass)
    throw new Error(
      qa.failures
        .map((f) => f.reason)
        .slice(0, 3)
        .join(' ')
    )
  for (const html of htmls) {
    const problems = hardProblems(html, {
      maxDiscountPercent: offers.maxDiscountPercent ?? 0,
      known: store.products.map((p) => p.title),
      brandName: store.brand.name,
      letter: !/<h[1-6]\b/i.test(html)
    })
    if (problems.length)
      throw new Error(
        problems
          .slice(0, 3)
          .map((p) => p.problem)
          .join(' ')
      )
  }
}
const readTool: Record<string, string> = {
  create_campaign: 'get_campaign',
  create_flow: 'get_flow',
  create_or_update_segment: 'get_segment',
  create_or_update_form: 'get_form',
  create_email_template: 'get_email_template',
  create_or_update_dnd_email_template: 'get_email_template'
}
async function verifyCreated(
  client: KlaviyoMcpClient,
  tool: string,
  id: string
) {
  const name = readTool[tool]
  if (!name) return false
  const schema = (await client.tools()).find(
    (t) => t.name === name
  )?.inputSchema
  const properties = schema?.properties as Record<string, unknown> | undefined
  const key = Object.keys(properties ?? {}).find(
    (k) =>
      k === 'id' ||
      k === `${name.replace(/^get_/, '').replace('email_', '')}_id`
  )
  if (!key) return false
  return createdObjectId(await client.call(name, { [key]: id })) === id
}
/** Durable intent before every external mutation. Unknown outcomes stop and
 * remain inspectable; neither polling nor a repeated confirmation replays them. */
export async function runGrosWork(
  db: SupabaseClient<Database>,
  id: string,
  deps: {
    connect?: (tenant: string) => Promise<KlaviyoMcpClient | null>
    preflight?: (
      db: SupabaseClient<Database>,
      tenant: string,
      steps: DraftStep[],
      work?: string
    ) => Promise<void>
    enabled?: () => boolean
    now?: () => number
  } = {}
) {
  const claim = await workRpc(db)('claim_gros_work', { work: id })
  if (claim.error || !claim.data) return
  const w = claimSchema.parse(claim.data)
  const cp = workCheckpointSchema.parse(w.checkpoint)
  const until = (deps.now ?? Date.now)() + 90000
  const save = async (
    state: 'queued' | 'running' | 'succeeded' | 'blocked' | 'unknown',
    progress: string
  ) => {
    const r = await workRpc(db)('save_gros_work_progress', {
      work: id,
      lease: w.lease,
      checkpoint: cp as unknown as Json,
      state,
      progress: progress.slice(0, 500)
    })
    if (r.error) throw new Error('Work progress could not be saved.')
  }
  try {
    if (cp.inFlight) {
      await save(
        'unknown',
        'A previous creation request may have completed. Check Klaviyo before continuing.'
      )
      return
    }
    const proposal = checkedWork(w.proposal)
    if (!(deps.enabled ?? draftCreationEnabled)()) {
      await save(
        'blocked',
        'Draft export is disabled by the server write lock. Your work is saved.'
      )
      return
    }
    await (deps.preflight ?? workPreflight)(db, w.tenant, proposal.steps, id)
    for (let i = cp.next; i < proposal.steps.length; i++) {
      if ((deps.now ?? Date.now)() + 45000 >= until) {
        await save('queued', 'Continuing draft creation from saved progress')
        return
      }
      const step = proposal.steps[i]!
      const args = resolveDraftReferences(
        checkDraftStep(step),
        cp.results.map((r) => r.id)
      )
      const resolved = { ...step, argumentsJson: JSON.stringify(args) }
      checkDraftStep(resolved)
      // Re-read the connection between steps, so a disconnect/account change
      // prevents a subsequent mutation. In-flight provider calls may finish.
      const client = await (
        deps.connect ?? ((t) => connectedMcp(db, t, 'draft'))
      )(w.tenant)
      if (!client)
        throw new Error('Reconnect Klaviyo MCP to create these drafts.')
      if (!(await client.tools()).some((t) => t.name === step.tool))
        throw new Error(
          'A required draft tool is unavailable to this account. Revise the proposal.'
        )
      cp.inFlight = true
      await save('running', step.label)
      const result = await client.createDraft(resolved)
      const created = createdObjectId(result)
      if (!created) {
        await save(
          'unknown',
          'Klaviyo may have created this object but did not return a usable ID. Check Klaviyo before making another copy.'
        )
        return
      }
      cp.results.push({
        step: i,
        tool: step.tool,
        id: created,
        verified: false,
        note: step.label
      })
      cp.next = i + 1
      cp.inFlight = false
      await save('running', 'Draft created; checking it in Klaviyo')
      const verified = await verifyCreated(client, step.tool, created).catch(
        () => false
      )
      cp.results[cp.results.length - 1]!.verified = verified
      if (!verified) {
        await save(
          'unknown',
          'A draft was created, but its read-back could not be verified. Review the saved result in Klaviyo before continuing.'
        )
        return
      }
      await save('running', 'Draft verified')
    }
    await save(
      'succeeded',
      'Drafts created and checked in Klaviyo. Review them there before publishing or sending.'
    )
  } catch (error) {
    const uncertain = cp.inFlight || cp.results.length > 0
    await save(
      uncertain ? 'unknown' : 'blocked',
      uncertain
        ? 'Draft creation stopped. A request may have completed; review the results and Klaviyo before creating another copy.'
        : error instanceof Error
          ? error.message
          : 'Draft creation could not start. Your work is saved.'
    ).catch(() => undefined)
  }
}
