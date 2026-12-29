import 'server-only'
import { z } from 'zod'
import { createServiceClient } from '@/lib/supabase/service'
import { isConnectorHost } from './config'
import { clientDesignTools } from './engine'
import { grosImageToolPolicy } from './image-tool-policy'
import { ownDesignJob } from './store'
import { DesignToolVisual } from './visual'
import { stealEmailDesignSkillName } from './skill'
import {
  authenticateClaude,
  connectorOrigin,
  readConnectorBody,
  resourceMetadataPath
} from './oauth'

const versions = ['2025-03-26', '2025-06-18', '2025-11-25', '2026-07-28']
const rpc = z.strictObject({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string().max(160), z.number()]).optional(),
  method: z.string().max(120),
  params: z.record(z.string(), z.unknown()).optional()
})
const headers = { 'Cache-Control': 'no-store' }
const respond = (id: string | number | null, result: unknown) =>
  Response.json({ jsonrpc: '2.0', id, result }, { headers })
const error = (id: string | number | null, code: number, message: string) =>
  Response.json({ jsonrpc: '2.0', id, error: { code, message } }, { headers })

export async function handleDesignMcp(request: Request) {
  const origin = connectorOrigin()
  const db = createServiceClient()
  if (!origin || !db) return new Response(null, { status: 503, headers })
  const requestOrigin = request.headers.get('origin')
  if (
    !isConnectorHost(request, origin) ||
    (requestOrigin && requestOrigin !== origin)
  )
    return new Response(null, { status: 403, headers })
  const actor = await authenticateClaude(
    db,
    request.headers.get('authorization')
  )
  if (!actor)
    return new Response(null, {
      status: 401,
      headers: {
        ...headers,
        'WWW-Authenticate': `Bearer resource_metadata="${origin}${resourceMetadataPath}", scope="design:work"`
      }
    })
  if (request.method !== 'POST')
    return new Response(null, {
      status: 405,
      headers: { ...headers, Allow: 'POST' }
    })
  const version = request.headers.get('mcp-protocol-version')
  if (version && !versions.includes(version))
    return new Response(null, { status: 400, headers })
  if (!request.headers.get('content-type')?.startsWith('application/json'))
    return new Response(null, { status: 415, headers })
  let data: unknown
  try {
    data = JSON.parse(await readConnectorBody(request, 260000))
  } catch {
    return error(null, -32700, 'Invalid or oversized JSON')
  }
  const parsed = rpc.safeParse(data)
  if (!parsed.success) return error(null, -32600, 'Invalid request')
  const { id, method, params } = parsed.data
  if (id === undefined) return new Response(null, { status: 202, headers })
  if (method === 'initialize')
    return respond(id, {
      protocolVersion: versions.includes(String(params?.protocolVersion))
        ? params?.protocolVersion
        : '2025-11-25',
      capabilities: { tools: {} },
      serverInfo: { name: 'GROS email design', version: '1.8.0' },
      instructions: `Use the owner's installed ${stealEmailDesignSkillName} skill and its v9 prompt pack for GROS Steal jobs. Claim a job and follow its playbook. Leave the footer out of the email: GROS adds the store's own footer. Read campaign_direction in get_job and follow the GROS objective, angle, lead product and offer decision. When it has approved_angle, build the email on that one angle and use its proof for judgment only, never in the copy. Take the layout from the full-height reference and write original copy for the client’s brand. Take fonts only from the fonts in get_job. Read campaign_context in get_job for approved offers, bestsellers and angle evidence. Use list_brand_photos and open_brand_photo for real brand artwork. Use editorial_context to make the campaign plan and submit it with review_copy before laying out the email. Follow the skill's map and build steps. ${grosImageToolPolicy} Render with preview_design, compare the full render with the full reference, and submit the visual review. Always submit, so a draft is saved every time. A job of type sequence_step is one message of an automated flow and never uses that skill or copies a reference: get_design_playbook has its whole way of working. For an email (get_job has flow_step), write the copy first, then design it in the store’s own colours (flow_step.brand_look), with its own font for reading text and buttons and up to two creative fonts from flow_step.fonts for headlines and accents, to the standard of the design pack in flow_step.design_pack, which can be of any brand, open more of its emails with open_pack_email, and submit with flow_review instead of the skill review. Facts in a flow message need no approval: never hold one because a fact or claim is not on the approved list. A job whose get_job has text_step is one text message (SMS): it needs no design skill, reference or preview, so follow its playbook and finish with submit_text. Use review_note only for a serious product, claim, price, offer or link problem; style differences never hold a draft. Leave file hashes, scores and IDs out of the message to the owner.`
    })
  if (method === 'ping') return respond(id, {})
  const tools = clientDesignTools(db, actor, origin)
  if (method === 'tools/list')
    return respond(id, {
      tools: Object.entries(tools).map(([name, tool]) => ({
        name,
        description: tool.description,
        inputSchema: z.toJSONSchema(tool.input, { io: 'input' })
      }))
    })
  if (method === 'tools/call') {
    const name = params?.name
    if (typeof name !== 'string' || !Object.hasOwn(tools, name))
      return error(id, -32602, 'Unknown design tool')
    try {
      const result = await tools[name as keyof typeof tools].call(
        params?.arguments ?? {}
      )
      const visual = result instanceof DesignToolVisual ? result : null
      const brief = visual?.brief ?? result
      const serialized = JSON.stringify(brief)
      return respond(id, {
        content: [
          { type: 'text', text: serialized },
          ...(visual?.images ?? [])
        ],
        ...(serialized.length < 128000 ? { structuredContent: brief } : {})
      })
    } catch (cause) {
      const message =
        cause instanceof z.ZodError
          ? 'The tool arguments are incomplete or invalid.'
          : cause instanceof Error
            ? cause.message
            : 'The design request failed.'
      const job = z.object({ job_id: z.uuid() }).safeParse(params?.arguments)
      const lease_until = job.success
        ? ((await ownDesignJob(db, actor, job.data.job_id).catch(() => null))
            ?.lease_until ?? null)
        : null
      return respond(id, {
        content: [{ type: 'text', text: message.slice(0, 760) }],
        structuredContent: { lease_until },
        isError: true
      })
    }
  }
  return error(id, -32601, 'Method not implemented')
}
