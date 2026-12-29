import 'server-only'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { runAi } from '@/features/ai/run'
import {
  contentStep,
  plannedEmail,
  sectionsStep,
  type BuildAgents,
  type BuildCtx
} from '@/features/email-build/build'
import { agentEnv, buildAgentsFor } from '@/features/email-build/agents'
import { letterCopyStep } from '@/features/email-build/letter-steps'
import type { StoreSource } from '@/features/email-build/ports'
import { memoryFallbackLog } from '@/features/fallback/log'
import { ownNumbers } from '@/features/copy-qa/check'
import type { Letter } from '@/features/letter/letter'
import { SupabaseOfferSource } from '@/features/offers/source'
import type { OfferSource } from '@/features/offers/source'
import { ownStoreSource } from '@/features/onboarding/store-source'
import {
  isMessage,
  SetupNeed,
  type SetupInput,
  type SetupPreview
} from './setup-contract'
import { setupPlan } from './setup-plan'
import type { SetupDb } from './setup-store'

/**
 * GROS-ASK-003: the words of a text email, shown in the chat before anything
 * is created. The same writer and the same checks as the build; the build
 * then uses exactly the letter he read (`ownerLetter`). Saves nothing.
 */
export async function previewLetter(
  db: SetupDb,
  tenant: string,
  x: {
    request: string
    input: SetupInput
    preview: SetupPreview
    angles?: Parameters<typeof setupPlan>[2]
    change?: { ask: string; previous?: Letter }
  },
  deps: {
    agents?: BuildAgents | null
    stores?: StoreSource
    offers?: OfferSource
    clock?: () => number
  } = {}
): Promise<Letter | null> {
  const built = deps.agents === undefined ? buildAgentsFor(db) : deps.agents
  if (!built) return null
  // No build exists yet, so its budget cannot be used: these calls count
  // against the workspace's own credits, as every chat does.
  const agents: BuildAgents =
    deps.agents === undefined
      ? {
          ...built,
          ai: (call) =>
            runAi(call, {
              ledger: new SupabaseBudgetLedger(db),
              env: agentEnv(process.env)
            })
        }
      : built
  const slot = setupPlan(
    x.preview,
    x.input.brief,
    x.angles,
    undefined,
    isMessage(x.input)
  ).batches[0]?.plan.slots[0]
  if (!slot || slot.format !== 'text') return null
  const planned = plannedEmail.parse(slot)
  const store = {
    ...(await (deps.stores ?? ownStoreSource(db)).read(tenant, {
      keep: x.input.productIds
    })),
    timezone: x.preview.timezone
  }
  const ctx: BuildCtx = {
    tenantId: tenant,
    callerKey: `letter-preview:${x.request}`,
    // Nothing was built, so there is no build to explain in the run log.
    fallbacks: memoryFallbackLog(),
    agents,
    ...(deps.clock ? { clock: deps.clock } : {})
  }
  const offers = deps.offers ?? new SupabaseOfferSource(db)
  const sections = await sectionsStep({ planned, store, offers }, ctx)
  if (!sections.ok) return null
  // GROS-ASK-004: no letter could say it and pass, so he hears why.
  const max = sections.output.rules.maxDiscountPercent ?? 0
  const over = [...ownNumbers(planned.ownerMessage).discounts].find(
    (percent) => percent > max
  )
  if (over !== undefined)
    throw new SetupNeed(
      max > 0
        ? `Your email says ${over}% off, but the most you allow is ${max}%. Tell me another percent, or change your max discount.`
        : `Your email says ${over}% off, but you allow no discounts yet. Tell me to leave it out, or set your max discount.`,
      'codes'
    )
  const locked = await contentStep(
    { planned, store, sections: sections.output },
    ctx
  )
  const made = await letterCopyStep(
    {
      store,
      locked,
      ...(planned.ownerMessage ? { message: planned.ownerMessage } : {}),
      ...(x.change ? { change: x.change } : {})
    },
    ctx
  )
  // A plain letter is not what he asked for: say so instead.
  return made.ok && made.output.written ? made.output.letter : null
}
