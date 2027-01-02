import { z } from 'zod'
import { workProposalSchema } from './work-contract'
import { pilotHeard } from '@/features/autopilot/pilot'
import { ruleHeard } from '@/features/brand-rules/heard'
import { codeHeard } from './code-offer'
import { closedHeard } from './closed-offer'
import { dateHeard } from './date-offer'
import { campaignUiSchema } from '@/features/campaign-workspace/contracts'
import {
  replicaRequestSchema,
  replicaCheckpointSchema
} from '@/features/email-replica/contracts'

export const toolNames = [
  'workspace',
  'analytics',
  'campaigns',
  'flows',
  'audiences',
  'catalog',
  'metrics',
  'campaign_detail',
  'flow_detail',
  'forms',
  'form_detail',
  'inspiration',
  'plan',
  'holidays',
  'results',
  'capabilities',
  'klaviyo_read',
  'work_item',
  'file_query',
  'shopify',
  // GROS-SMART-001: what the app already saved about the store.
  'calendar',
  'sent_emails',
  'flow_results',
  'customers',
  'store_status',
  'learned',
  // GROS-SMART-003: what was said in other chats, or earlier in this one.
  'earlier_chats',
  // GROS-SMART-007: his popups, who saw them and who signed up.
  'popup_results'
] as const
export const toolSchema = z.object({
  name: z.enum(toolNames),
  question: z.string().max(2000).nullable(),
  id: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,80}$/)
    .nullable()
})
export type ChatTool = z.infer<typeof toolSchema>
export const workflowSchema = z.object({
  kind: z.enum(['start_plan', 'build_email', 'change_goal']),
  run: z.uuid().nullable(),
  slot: z.number().int().min(0).max(19).nullable(),
  campaign: z.uuid().nullable(),
  value: z.string().min(1).max(1000).nullable()
})
export const draftSchema = z.object({
  title: z.string().max(120),
  subject: z.string().max(200),
  preview: z.string().max(250),
  body: z.string().max(3500)
})
export const decisionSchema = z.object({
  message: z.string().min(1).max(5000),
  tools: z.array(toolSchema).max(3),
  followUps: z.array(z.string().min(1).max(200)).max(3),
  draft: draftSchema.nullable(),
  proposal: workProposalSchema.nullable().default(null),
  replica: replicaRequestSchema.nullable().default(null),
  campaignUi: campaignUiSchema.nullable().default(null),
  actions: z.array(workflowSchema).max(2).default([]),
  /**
   * GROS-SMART-001: addresses of pages to open, from the app guide or a
   * tool's `open`. The app checks each one and writes its words itself.
   */
  open: z.array(z.string().max(200)).max(3).default([]),
  /** BRAND-RULES-001: a hard rule to offer; almost always null. */
  rule: ruleHeard.default(null),
  /** GROS-SMART-002: a discount code he named, to save with one click. */
  code: codeHeard.default(null),
  /** GROS-SMART-008: a day of the brand he named, to keep with one click. */
  event: dateHeard.default(null),
  /** GROS-SMART-011: days he is closed, to keep free with one click. */
  closed: closedHeard.default(null),
  /** ASK-CHAT-001: what to do with a campaign of Autopilot. */
  pilot: pilotHeard.default(null)
})
export type ChatDecision = z.infer<typeof decisionSchema>
export type ToolObservation = {
  tool: ChatTool
  label: string
  data: unknown
}
export const checkpointSchema = z.object({
  observations: z
    .array(z.object({ tool: toolSchema, label: z.string(), data: z.unknown() }))
    .max(12),
  steps: z.number().int().min(0).max(8),
  analyticsCalls: z.number().int().min(0).max(2),
  pendingTools: z.array(toolSchema).max(3).default([]),
  replica: replicaCheckpointSchema.nullable().default(null)
})
export type ChatCheckpoint = z.infer<typeof checkpointSchema>
export const emptyCheckpoint = (): ChatCheckpoint => ({
  observations: [],
  steps: 0,
  analyticsCalls: 0,
  pendingTools: [],
  replica: null
})
export type TurnStatus = {
  id: string
  chat: string
  status: 'queued' | 'running' | 'succeeded' | 'failed'
  progress: string
  body: string | null
  canResume: boolean
}
