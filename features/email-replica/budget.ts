import { z } from 'zod'
import type { AiBudgetGroup } from '@/features/ai/budget-ledger'
import type { AiCall } from '@/features/agents/runtime'
import {
  designStepDefaults,
  type DesignReasoning
} from '@/features/ai/design-models'

/** The SQL reservation enforces the hard micro-USD ceiling. PHOTO-TAG-001:
 * the ceiling is the admin's design allowance (`ai_design_settings`, $3
 * unless changed on the AI page), so a stronger design model fits. Target
 * is an efficiency goal, never an asserted actual price or a reason to
 * weaken QA. The answer room matches the 48 KB response limit. */
export const referenceDesignBudget = {
  defaultAllowanceMicro: 3_000_000,
  targetMicro: 500_000,
  maxAnswerTokens: 14_000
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

/** Keep the capable configured model and complete answer room. The
 * thinking level is the admin's choice for the step (high for the build,
 * medium for its correction by default); prompt editors cannot increase
 * this feature's output allowance. */
export function referenceDesignCall(
  call: Parameters<AiCall>[0],
  group: AiBudgetGroup,
  correction: boolean,
  reasoning: DesignReasoning = correction
    ? designStepDefaults.reference_repair.reasoning
    : designStepDefaults.reference_design.reasoning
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
      reasoningEffort: reasoning
    }
  }
}
