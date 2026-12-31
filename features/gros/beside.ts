import type { CampaignPlan } from '@/features/campaign-workspace/contracts'
import { readAnswer, type RichAnswer } from './answer'
import type { WorkRef } from './work-contract'

/**
 * CHAT-ROOM-001: what is too big for a chat bubble. It opens left of Ask GROS,
 * and the chat keeps one line that opens it again.
 */
export type BesideItem = {
  /** The answer that carries it. */
  message: string
  title: string
  label: string
} & (
  | { kind: 'saved'; work: WorkRef }
  | { kind: 'plan'; plan: CampaignPlan & { type: 'plan' }; approved: boolean }
  | { kind: 'draft'; draft: NonNullable<RichAnswer['draft']> }
)

/** Saved work holds the written email too, so it comes first. */
export function besideItem(message: string, body: string): BesideItem | null {
  const answer = readAnswer(body)
  if (!answer) return null
  const work = answer.artifacts?.[0]
  if (work)
    return {
      kind: 'saved',
      message,
      title: work.title,
      label: `Saved ${work.kind}`,
      work
    }
  const ui = answer.campaignUi
  if (ui?.type === 'plan')
    return {
      kind: 'plan',
      message,
      title: ui.title,
      label: 'Campaign plan',
      plan: ui,
      approved: !!answer.approved
    }
  return answer.draft
    ? {
        kind: 'draft',
        message,
        title: answer.draft.title,
        label: 'Email draft',
        draft: answer.draft
      }
    : null
}
