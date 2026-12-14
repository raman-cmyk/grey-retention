import { z } from 'zod'
import type { AiBudgetGroup } from '@/features/ai/budget-ledger'
import type { AiCall } from '@/features/agents/runtime'

/** Bound response size, without a per-design monetary ceiling or price target.
 * Reservations still enforce the workspace package and daily allowances. */
export const referenceDesignBudget = {
  maxAnswerTokens: 10_000
} as const

/** Campaign caller is immutable design UUID:revision; chat caller is turnUUID.
 * Editable checkpoints and attempts never create a fresh spend group. */
export function referenceDesignBudgetGroup(turn: string): AiBudgetGroup | null {
  const parts = turn.split(':')
  if (parts.length > 2 || (parts[1] !== undefined && !/^\d+$/.test(parts[1])))
    return null
  const parsed = z.uuid().safeParse(parts[0])
  return parsed.success
    ? { kind: 'reference-email', id: parsed.data.toLowerCase() }
    : null
}

/** Keep the capable configured model and complete answer room. Bound extra
 * reasoning; prompt editors cannot increase this feature's output allowance. */
export function referenceDesignCall(
  call: Parameters<AiCall>[0],
  group: AiBudgetGroup,
  correction: boolean
): Parameters<AiCall>[0] {
  return {
    ...call,
    budgetGroup: group,
    request: {
      ...call.request,
      maxOutputTokens: Math.min(
        call.request.maxOutputTokens,
        referenceDesignBudget.maxAnswerTokens
      ),
      reasoningEffort: correction ? 'none' : 'low'
    }
  }
}
