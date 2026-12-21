import 'server-only'
import type { AgentDefinition } from '@/features/agents/runtime'
import type { BudgetLedger } from '@/features/ai/budget-ledger'
import { maxImages } from '@/features/ai/run'
import { estimateCloneAgent } from '@/features/figma-design/clone-agent-estimate'
import { readCloneDesignBudget } from '@/features/figma-design/clone-design-budget'
import type { CampaignDb } from '../campaign-store'
import type { V9PromptInput } from './prompts'

export const guardedV9Policy = 'budget-v1'
export const sonnetV9Policy = 'sonnet-v2'
export type V9ExecutionPolicy = typeof guardedV9Policy | typeof sonnetV9Policy

/** Estimate the known part of a later call using the same prices, image
 * overhead and response cap as dispatch. Work produced later can add input. */
export async function estimateV9Call(
  definition: AgentDefinition<V9PromptInput, unknown>,
  input: V9PromptInput,
  context: Parameters<typeof estimateCloneAgent>[2],
  maxOutputTokens = definition.maxOutputTokens,
  preparation?: true
) {
  const { images } = input
  if (
    images.length > maxImages ||
    images.some((image) => image.base64.length > 4_000_000)
  )
    throw new Error('The brand and reference exceed the v9 image allowance.')
  try {
    const { estimateMicro } = await estimateCloneAgent(
      { ...definition, maxOutputTokens },
      input,
      context,
      'anthropic',
      preparation
    )
    return estimateMicro
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === 'clone_estimate_request_rejected'
    )
      throw new Error(
        'GROS could not prepare a valid Claude request for the HTML build or review.'
      )
    throw error
  }
}

/** Guard headroom first. The existing atomic ledger still enforces all caps
 * and is the only place that reserves or settles any usage. */
export function protectV9Finish(
  ledger: BudgetLedger,
  readRemaining: () => Promise<number>,
  finishingMicro: number
): BudgetLedger {
  if (!finishingMicro) return ledger
  return {
    async reserve(input) {
      let remaining: number
      try {
        remaining = await readRemaining()
      } catch {
        return { ok: false, code: 'ledger_unavailable' }
      }
      if (input.estimateMicro + finishingMicro > remaining)
        return { ok: false, code: 'cap_reached' }
      return ledger.reserve(input)
    },
    settle: (input) => ledger.settle(input)
  }
}

export function guardedV9Ledger(
  ledger: BudgetLedger,
  db: CampaignDb,
  tenant: string,
  design: string,
  finishingMicro: number
) {
  return protectV9Finish(
    ledger,
    async () =>
      (
        await readCloneDesignBudget(db, {
          tenant_id: tenant,
          consumer_id: design
        })
      ).remainingMicro,
    finishingMicro
  )
}
