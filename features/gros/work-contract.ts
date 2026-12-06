import { z } from 'zod'
import {
  checkDraftStep,
  draftStepSchema
} from '@/lib/providers/klaviyo/mcp-policy'

export const workKinds = [
  'campaign',
  'flow',
  'segment',
  'email',
  'form',
  'calendar',
  'audit',
  'report'
] as const
export const workProposalSchema = z
  .object({
    kind: z.enum(workKinds),
    title: z.string().trim().min(2).max(160),
    summary: z.string().trim().min(1).max(600),
    content: z.string().min(1).max(16000),
    steps: z.array(draftStepSchema).max(8)
  })
  .strict()
export type WorkProposal = z.infer<typeof workProposalSchema>
export const workRefSchema = z.object({
  id: z.uuid(),
  kind: z.enum(workKinds),
  title: z.string().max(160)
})
export type WorkRef = z.infer<typeof workRefSchema>
export function checkedWork(input: unknown): WorkProposal {
  const proposal = workProposalSchema.parse(input)
  for (const step of proposal.steps) checkDraftStep(step)
  if (JSON.stringify(proposal).length > 60000)
    throw new Error('Split this work into smaller proposals.')
  return proposal
}
