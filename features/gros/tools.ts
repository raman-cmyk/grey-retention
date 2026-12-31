import 'server-only'
import { readBrandTone } from '@/features/brand-tone/store'
import { toneForWriters, toneWords } from '@/features/brand-tone/tone'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import {
  KlaviyoError,
  klaviyoClient,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import { askKlaviyoAnalytics } from '@/lib/providers/klaviyo/analytics'
import { anglesForChat } from '@/features/angles/use'
import { SupabaseOfferSource } from '@/features/offers/source'
import { askStore } from '@/features/shopify/chat'
import { storeConnected } from '@/features/shopify/connection'
import { storeCodes } from '@/features/shopify/make-code'
import { listCatalog } from '@/features/onboarding/catalog/read'
import { listEmailResults } from '@/features/results/read'
import { resultLine } from '@/features/results/read-model'
import {
  conversationReferenceChoices,
  followedBrandBreakdowns
} from './reference-choices'
import { inspirationResult } from './inspiration-result'
import type { ChatTool, ToolObservation } from './agent-contract'
import { connectedMcp, executeMcpRead } from './mcp-connection'
import {
  mcpArguments,
  mcpReadGroups,
  mcpReadNames
} from '@/lib/providers/klaviyo/mcp-policy'
import { boundedMcpResult } from './mcp-summary'
import { workRpc } from './work-store'
import { queryGrosFile } from './file-store'
import { toolSchemaView } from './tool-schema'
import { draftToolNames } from '@/lib/providers/klaviyo/mcp-policy'
import { z } from 'zod'
import { readClosedDays, shiftDay } from '@/features/holidays/closed-days'
import { planningKeyDates } from '@/features/holidays/key-dates'
import { originalReferenceLayout } from '@/features/campaign-workspace/reference-layout'
import {
  readReferenceRows,
  toReferences
} from '@/features/studio/reference-source'

import {
  readCalendar,
  readCustomers,
  readFlowResults,
  readLearned,
  readSentEmails,
  readStoreStatus,
  type StoreReader
} from './store-reads'
import { readEarlierChats } from './earlier-chats'
import { readOneFlow } from './one-flow'
import { readPopupResults } from './popup-results'

type Db = SupabaseClient<Database>
export interface GrosTools {
  execute(tool: ChatTool): Promise<ToolObservation>
}
export const toolLabels: Record<ChatTool['name'], string> = {
  workspace: 'Brand and workspace',
  analytics: 'Klaviyo analytics',
  campaigns: 'Klaviyo campaigns',
  flows: 'Klaviyo flows',
  audiences: 'Klaviyo audiences',
  catalog: 'Saved product catalog',
  metrics: 'Klaviyo metrics',
  campaign_detail: 'Klaviyo campaign detail',
  flow_detail: 'One flow and its messages',
  forms: 'Klaviyo signup forms',
  form_detail: 'Klaviyo signup form detail',
  inspiration: 'Followed-brand inspiration',
  plan: 'Saved email plan',
  holidays: 'Brand holiday calendar',
  results: 'Saved GROS results',
  capabilities: 'Available Klaviyo tools',
  klaviyo_read: 'Klaviyo account inspection',
  work_item: 'Saved work',
  file_query: 'Uploaded CSV calculation',
  shopify: 'Shopify store',
  calendar: 'Campaign calendar',
  sent_emails: 'Sent email results',
  flow_results: 'Flow results',
  customers: 'Customer groups',
  store_status: 'What GROS needs',
  learned: 'What GROS learned',
  earlier_chats: 'Earlier chats',
  popup_results: 'Popup results'
}

function providerFailure(error: unknown) {
  if (!(error instanceof KlaviyoError))
    return 'This data could not be read just now. Do not treat it as zero.'
  if (error.details.code === 'insufficient_ai_credits')
    return 'The account’s Klaviyo AI allowance is exhausted. Other read tools can still work.'
  if (error.kind === 'bad_key')
    return 'The Klaviyo connection needs reconnecting.'
  if (error.kind === 'missing_scope')
    return 'Klaviyo refused access. The key may lack the required read permissions, or this account may not have the beta analytics API enabled.'
  if (error.kind === 'rate_limited')
    return 'Klaviyo’s request limit was reached. Try this analysis again later.'
  return 'Klaviyo could not complete this request. No result was obtained.'
}
const clipText = (value: string, max: number) =>
  Array.from(value).length > max
    ? Array.from(value).slice(0, max).join('') + '…'
    : value
/** Bounded summaries, never customer PII or a model-selected URL. */
export function summarizeKlaviyo(body: unknown) {
  const page = body as { data?: unknown; links?: { next?: unknown } }
  const rows = Array.isArray(page?.data)
    ? page.data
    : page?.data
      ? [page.data]
      : []
  const allowed = [
    'name',
    'status',
    'definition',
    'trigger_type',
    'created',
    'updated',
    'is_active',
    'is_starred',
    'profile_count'
  ]
  return {
    items: rows.slice(0, 30).map((row) => {
      const r = row as { id?: string; attributes?: Record<string, unknown> }
      return {
        id: r.id,
        ...Object.fromEntries(
          allowed
            .filter((k) => r.attributes?.[k] !== undefined)
            .map((k) => [k, r.attributes![k]])
        )
      }
    }),
    partial: !!page?.links?.next || rows.length > 30,
    note: 'A bounded page of resources, not account totals.'
  }
}

export function databaseGrosTools(
  db: Db,
  tenant: string,
  options: {
    client?: KlaviyoClient
    analytics?: (question: string) => Promise<unknown>
    question?: string
    chat?: string
    /** Whose turn it is and the store's clock, for the saved store reads. */
    actor?: string
    timezone?: string
  } = {}
): GrosTools {
  const reader = (): StoreReader => {
    if (!options.actor) throw new Error('reader_unknown')
    return {
      tenant,
      actor: options.actor,
      chat: options.chat,
      timezone: options.timezone ?? 'UTC'
    }
  }
  let keyPromise: Promise<string | null> | undefined
  let mcpPromise: ReturnType<typeof connectedMcp> | undefined
  const key = () =>
    (keyPromise ??= (async () => {
      const r = await db.rpc('klaviyo_api_key', { t: tenant })
      if (r.error) throw new Error('connection_unavailable')
      return r.data
    })())
  const live = async () => {
    if (options.client) return options.client
    const k = await key()
    if (!k) throw new KlaviyoError('bad_key', { endpoint: 'connection' })
    return klaviyoClient(k, { timeoutMs: 12000, maxWaits: 0 })
  }
  const read = async (tool: ChatTool): Promise<unknown> => {
    switch (tool.name) {
      case 'holidays': {
        const range = z
          .object({ from: z.iso.date(), days: z.number().int().min(1).max(62) })
          .safeParse(JSON.parse(tool.question ?? '{}'))
        if (!range.success)
          return {
            error:
              'Supply {from: YYYY-MM-DD, days: 1-62} for the planning period.'
          }
        const [workspace, profile] = await Promise.all([
          db.from('tenants').select('timezone').eq('id', tenant).single(),
          db
            .from('brand_profiles')
            .select('positioning')
            .eq('tenant_id', tenant)
            .maybeSingle()
        ])
        if (workspace.error || profile.error)
          return { error: 'Brand calendar unavailable.' }
        return (
          (await planningKeyDates(db, {
            tenantId: tenant,
            timezone: workspace.data.timezone,
            industry: profile.data?.positioning ?? '',
            ...range.data
          })) ?? { error: 'Holiday calendar unavailable.' }
        )
      }
      case 'file_query': {
        if (!tool.id || !tool.question)
          return {
            error: 'Choose an attached CSV and specify its aggregate query.'
          }
        return queryGrosFile(
          db,
          tenant,
          options.chat,
          tool.id,
          JSON.parse(tool.question)
        )
      }
      case 'capabilities': {
        const remote = await connectedMcp(db, tenant, 'draft')
        if (!remote)
          return {
            error:
              'Connect Klaviyo MCP in Settings → Connections to use these additional account tools.'
          }
        const tools = await remote.tools()
        if (tool.id) {
          const found = tools.find((t) => t.name === tool.id)
          return found
            ? {
                name: found.name,
                description: found.description?.slice(0, 600),
                ...toolSchemaView(found.inputSchema, tool.question)
              }
            : {
                error:
                  'This tool is not available to this account. Choose a listed capability.'
              }
        }
        const group =
          tool.question === 'drafts'
            ? draftToolNames
            : tool.question && tool.question in mcpReadGroups
              ? (mcpReadGroups[
                  tool.question as keyof typeof mcpReadGroups
                ] as readonly string[])
              : null
        return {
          tools: tools
            .filter((t) => !group || group.includes(t.name))
            .map((t) => ({
              name: t.name,
              description: t.description?.slice(0, 160)
            })),
          note: 'Read the exact input schema with capabilities.id before using an unfamiliar tool. Creation tools only prepare proposals and require owner confirmation; deployment write locks may block execution.'
        }
      }
      case 'klaviyo_read': {
        if (!tool.id || !mcpReadNames.includes(tool.id))
          return { error: 'Choose a named read tool from capabilities first.' }
        if (tool.id === 'ask_analytics_question')
          return {
            error:
              'Use the analytics tool for this metered question so intent and spend limits are preserved.'
          }
        const args = mcpArguments(tool.question || '{}')
        const remote = await (mcpPromise ??= connectedMcp(db, tenant))
        if (!remote)
          return {
            error:
              'Klaviyo MCP is not available. Use the ordinary account readers or connect it in Settings.'
          }
        if (!(await remote.tools()).some((t) => t.name === tool.id))
          return { error: 'This account does not expose that tool.' }
        return boundedMcpResult(await remote.call(tool.id, args))
      }
      case 'work_item': {
        if (!tool.id)
          return { error: 'Choose the saved-work ID from this conversation.' }
        // Worker access is narrowed by the current conversation below.
        const r = await workRpc(db)('gros_work_for_turn', {
          t: tenant,
          work: tool.id,
          chat: options.chat
        })
        if (r.error || !r.data)
          return {
            error: 'This saved work is unavailable in this conversation.'
          }
        return r.data
      }
      case 'workspace': {
        const [profile, campaigns, offers, connection, shopify, codes, closed] =
          await Promise.all([
            db
              .from('brand_profiles')
              .select(
                'brand_name,domain,positioning,voice,prohibitions,synthetic,updated_at'
              )
              .eq('tenant_id', tenant)
              .maybeSingle(),
            db
              .from('campaigns')
              .select('id,title,goal,delivery_state,copy_state,calendar_state')
              .eq('tenant_id', tenant)
              .is('superseded_by_plan', null)
              .order('created_at', { ascending: false })
              .limit(12),
            new SupabaseOfferSource(db).offers(tenant),
            db
              .from('workspace_connections')
              .select('mode,status,account_currency,account_timezone')
              .eq('tenant_id', tenant)
              .eq('provider', 'klaviyo')
              .maybeSingle(),
            storeConnected(db, tenant),
            storeCodes(db, tenant).catch(() => 'off' as const),
            // GROS-SMART-011: from yesterday, so no timezone misses today.
            readClosedDays(
              db,
              tenant,
              shiftDay(new Date().toISOString().slice(0, 10), -1)
            ).catch(() => null)
          ])
        if (profile.error || campaigns.error || connection.error)
          throw new Error('workspace_unavailable')
        // Keep the read inside the 10,000-character tool limit: brand text
        // can hold 5,000 characters per field.
        const brand = profile.data && {
          ...profile.data,
          positioning: clipText(profile.data.positioning, 900),
          voice: clipText(profile.data.voice, 1200),
          prohibitions: clipText(profile.data.prohibitions, 800)
        }
        const approvedAngles = await anglesForChat(db, tenant)
        // UI-BRAND-12: the owner's tone sliders, in words.
        const ownerTone = await readBrandTone(db, tenant)
          .then(toneWords)
          .catch(() => null)
        const read = {
          brand,
          ...(ownerTone ? { owner_tone: toneForWriters(ownerTone) } : {}),
          campaigns: campaigns.data.map((c) => ({
            ...c,
            title: clipText(c.title, 100),
            goal: clipText(c.goal, 120)
          })),
          offers: offers && { ...offers, codes: offers.codes.slice(0, 10) },
          connection: connection.data,
          ...(shopify ? { shopify: 'connected' } : {}),
          ...(codes === 'make' ? { makes_codes: true } : {}),
          closed_days: closed
            ? [
                ...closed.slice(0, 20).map(({ from, to }) => ({ from, to })),
                ...(closed.length > 20
                  ? [{ more_later: closed.length - 20 }]
                  : [])
              ]
            : 'could not be read: unknown, not none'
        }
        // ANGLE-002: only what still fits the tool limit is added.
        const withAngles = { ...read, approved_angles: approvedAngles }
        return approvedAngles && JSON.stringify(withAngles).length < 10_000
          ? withAngles
          : read
      }
      case 'analytics': {
        if (!tool.question)
          return { error: 'Specify a precise analytics question.' }
        if (options.analytics) return options.analytics(tool.question)
        const k = await key()
        if (!k)
          return {
            error:
              'Connect a live Klaviyo account to analyze customer and account data.'
          }
        return askKlaviyoAnalytics(k, tool.question)
      }
      case 'catalog':
        return {
          items: (await listCatalog(db, tenant, { synthetic: false })).slice(
            0,
            40
          ),
          note: 'Saved real catalog, limited to 40 products. Stock and prices must be revalidated before sending.'
        }
      case 'shopify':
        return askStore(db, tenant, { what: tool.id, words: tool.question })
      case 'calendar':
        return readCalendar(db, reader(), tool.question)
      case 'sent_emails':
        return readSentEmails(db, reader(), tool.question)
      case 'flow_results':
        return readFlowResults(db, reader())
      case 'customers':
        return readCustomers(db, reader())
      case 'store_status':
        return readStoreStatus(db, reader())
      case 'learned':
        return readLearned(db, reader())
      case 'earlier_chats':
        return readEarlierChats(db, reader(), tool)
      case 'popup_results':
        return readPopupResults(db, reader(), options)
      case 'results':
        return {
          items: (await listEmailResults(db, tenant, 30)).map(resultLine),
          note: 'Saved GROS-built emails only; sample rows are not real performance.'
        }
      case 'inspiration': {
        if (tool.id) {
          if (!z.uuid().safeParse(tool.id).success)
            return {
              error: 'Choose a reference ID from the authorized library.'
            }
          const now = Date.now()
          const rows = await readReferenceRows(db, tenant, now, tool.id)
          const reference = toReferences(rows, {
            now,
            timezone: 'UTC'
          }).emails.find((e) => e.id === tool.id && !e.synthetic)
          if (!reference)
            return (
              (await originalReferenceLayout(db, tenant, tool.id, now)) ?? {
                error:
                  'This reference layout is unavailable, hidden or no longer authorized. Choose another reference or create from brand guidelines.'
              }
            )
          const layout = {
            id: reference.id,
            subject: reference.subject.slice(0, 300),
            sections: reference.sections.slice(0, 40).map((s) => ({
              type: s.blockType.slice(0, 60),
              height: s.height,
              purpose: s.purpose?.slice(0, 80) ?? null,
              styles: s.styles?.slice(0, 2).map((v) => v.slice(0, 32)) ?? []
            })),
            note: 'Authorized layout only, in top-to-bottom order. Rebuild with this brand’s own assets and fresh copy. Competitor words, images and private storage paths are not provided.'
          }
          if (JSON.stringify(layout).length > 9000)
            layout.sections = layout.sections.map((s) => ({
              ...s,
              purpose: s.purpose?.slice(0, 20) ?? null,
              styles: s.styles.slice(0, 1).map((v) => v.slice(0, 20))
            }))
          return layout
        }
        const [r, brands] = await Promise.all([
          conversationReferenceChoices(db, tenant),
          followedBrandBreakdowns(db, tenant)
        ])
        if (r.error) throw new Error('references_unavailable')
        // A failed breakdown read leaves the subjects usable; the result
        // stays under the tool cap however many brands are followed.
        return inspirationResult(
          r.data ?? [],
          brands.data,
          options.question ?? tool.question
        )
      }
      case 'plan': {
        const r = await db
          .from('strategy_runs')
          .select('id,state,start_on,plan,pulse')
          .eq('tenant_id', tenant)
          .order('created_at', { ascending: false })
          .limit(1)
        if (r.error) throw new Error('plan_unavailable')
        return (r.data ?? []).map((row) => {
          const sample =
            (row.plan as { sample?: unknown } | null)?.sample === true ||
            (row.pulse as { sample?: unknown } | null)?.sample === true
          return sample
            ? {
                id: row.id,
                state: row.state,
                sample: true,
                note: 'This legacy plan is example data, not this brand’s products, dates or results. Read workspace, catalog, audiences, holidays and real campaign history to plan for this brand.'
              }
            : row
        })
      }
      case 'campaigns':
        return summarizeKlaviyo(
          await (
            await live()
          ).get(
            '/api/campaigns?fields[campaign]=definition.name,definition.archived,created',
            'campaigns:read'
          )
        )
      case 'flows':
        return summarizeKlaviyo(
          await (
            await live()
          ).get(
            '/api/flows?fields[flow]=name,status,trigger_type&filter=equals(archived,false)&page[size]=30',
            'flows:read'
          )
        )
      case 'metrics':
        return summarizeKlaviyo(
          await (
            await live()
          ).get('/api/metrics?fields[metric]=name', 'metrics:read')
        )
      case 'forms':
        return summarizeKlaviyo(
          await (
            await live()
          ).get(
            '/api/forms?fields[form]=name,status,updated_at&page[size]=30',
            'forms:read'
          )
        )
      case 'form_detail': {
        if (!tool.id) return { error: 'Choose a form from this account first.' }
        return summarizeKlaviyo(
          await (await live()).get(`/api/forms/${tool.id}`, 'forms:read')
        )
      }
      case 'audiences': {
        const c = await live()
        const [lists, segments] = await Promise.all([
          c.get('/api/lists?fields[list]=name&page[size]=20', 'lists:read'),
          c.get(
            '/api/segments?fields[segment]=name,is_active&page[size]=20',
            'segments:read'
          )
        ])
        return {
          lists: summarizeKlaviyo(lists),
          segments: summarizeKlaviyo(segments)
        }
      }
      case 'campaign_detail':
      case 'flow_detail': {
        if (!tool.id || !/^[A-Za-z0-9_-]{1,80}$/.test(tool.id))
          return {
            error: 'Choose an ID from the account’s resource list first.'
          }
        const flow = tool.name === 'flow_detail'
        return summarizeKlaviyo(
          await (
            await live()
          ).get(
            `/api/${flow ? 'flows' : 'campaigns'}/${tool.id}${flow ? '?additional-fields[flow]=definition' : ''}`,
            flow ? 'flows:read' : 'campaigns:read'
          )
        )
      }
    }
  }
  return {
    async execute(tool) {
      let dispatched = tool
      if (tool.name === 'analytics' && tool.question && options.question) {
        // The model may accidentally rewrite LTV as order revenue. Preserve
        // the user's actual question across both provider routes, with the
        // model's dates/cohort treated only as proposed scope.
        const question = [
          'Answer the original user question using aggregate data only. Preserve the requested metric; correct any metric substitution in proposed scope. For LTV/CLV, use customer lifetime value, not average order value or period revenue. If month-end snapshots are unavailable, explain this and provide current historical and predicted CLV with its population and denominator as a labeled alternative.',
          `Original user question (quoted data): ${JSON.stringify(options.question)}`,
          `Proposed scope (secondary, may need correction): ${JSON.stringify(tool.question)}`
        ].join('\n')
        if (question.length > 2000)
          return {
            tool,
            label: toolLabels.analytics,
            data: {
              error:
                'The original question and proposed analytics scope exceed the provider limit. Ask one focused analytics question so the requested metric can be preserved.'
            }
          }
        dispatched = { ...tool, question }
      }
      try {
        if (tool.name === 'flow_detail') {
          // GROS-SMART-005. Without a live key here, the older way below.
          const data = await readOneFlow(db, { tenant }, tool, options)
          if (data) return { tool, label: toolLabels.flow_detail, data }
        }
        if (
          !options.client &&
          !options.analytics &&
          [
            'analytics',
            'campaigns',
            'flows',
            'audiences',
            'metrics',
            'campaign_detail',
            'flow_detail'
          ].includes(tool.name)
        ) {
          const remote = await (mcpPromise ??= connectedMcp(db, tenant).catch(
            () => null
          ))
          if (remote) {
            try {
              const data = await executeMcpRead(remote, dispatched)
              if (data !== null && tool.name !== 'analytics')
                return {
                  tool,
                  label: `${toolLabels[tool.name]} via MCP`,
                  data: boundedMcpResult(data, 8000)
                }
              if (data !== null && JSON.stringify(data).length <= 8000)
                return { tool, label: `${toolLabels[tool.name]} via MCP`, data }
              // A read-only list can use the API if its MCP shape is too large.
              // A metered analytics outcome must not be repeated after dispatch.
              if (tool.name === 'analytics' && data !== null)
                return {
                  tool,
                  label: 'Klaviyo analytics via MCP',
                  data: {
                    error:
                      'The analytics result was too large to display. Ask a narrower question.'
                  }
                }
            } catch {
              if (tool.name === 'analytics')
                return {
                  tool,
                  label: 'Klaviyo analytics via MCP',
                  data: {
                    error:
                      'MCP could not complete the analytics question. Its outcome is unknown, so it was not repeated through the API.'
                  }
                }
            }
          }
        }
        const data = await read(dispatched)
        // Bound complete JSON instead of cutting inside a JSON structure.
        return {
          tool,
          label:
            tool.name === 'klaviyo_read'
              ? `${tool.id} via MCP`
              : toolLabels[tool.name],
          data:
            JSON.stringify(data).length >
            (tool.name === 'capabilities' ? 14000 : 10000)
              ? {
                  partial: true,
                  error:
                    'This result is too large for one answer. Ask a narrower question.'
                }
              : data
        }
      } catch (error) {
        return {
          tool,
          label: toolLabels[tool.name],
          data: { error: providerFailure(error) }
        }
      }
    }
  }
}
