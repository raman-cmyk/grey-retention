import 'server-only'
import { z } from 'zod'
import { creditRpc } from '@/features/credits/rpc'
import { creditKinds } from '@/features/credits/summary'
import { createClient } from '@/lib/supabase/server'

/**
 * ADM-CONSOLE: the platform admin's reads. Each calls one admin command
 * (the database checks the admin) and checks its answer's shape; a failed
 * read is `null`, which the screen shows as its own error state.
 */
const when = z.string().nullable()

export const adminTeamSchema = z.object({
  me: z.uuid(),
  super: z.boolean(),
  admins: z.array(
    z.object({
      profileId: z.uuid(),
      email: z.string().nullable(),
      name: z.string(),
      role: z.enum(['super_admin', 'admin']),
      active: z.boolean(),
      since: when,
      lastSignIn: when
    })
  ),
  invites: z.array(
    z.object({
      id: z.uuid(),
      email: z.string(),
      role: z.enum(['super_admin', 'admin']),
      expiresAt: z.string(),
      expired: z.boolean(),
      createdAt: z.string()
    })
  )
})
export type AdminTeam = z.infer<typeof adminTeamSchema>

const tenantRole = z.enum(['owner', 'admin', 'staff'])
export const storeRowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  status: z.enum(['active', 'paused']),
  timezone: z.string(),
  onboarding: z.string(),
  createdAt: z.string(),
  owner: z.string().nullable(),
  ownerInvite: z.string().nullable(),
  members: z.number(),
  invites: z.number(),
  klaviyo: z.enum(['active', 'revoked']).nullable(),
  lastActivity: when
})
export type StoreRow = z.infer<typeof storeRowSchema>

export const storeSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  status: z.enum(['active', 'paused']),
  timezone: z.string(),
  onboarding: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  members: z.array(
    z.object({
      id: z.uuid(),
      profileId: z.uuid(),
      email: z.string().nullable(),
      name: z.string(),
      role: tenantRole,
      status: z.enum(['invited', 'active', 'inactive']),
      accountActive: z.boolean(),
      since: when,
      lastSignIn: when
    })
  ),
  invites: z.array(
    z.object({
      id: z.uuid(),
      email: z.string(),
      role: tenantRole,
      expiresAt: z.string(),
      expired: z.boolean(),
      createdAt: z.string()
    })
  ),
  klaviyo: z
    .object({
      status: z.enum(['active', 'revoked']),
      checkedAt: z.string(),
      missingScopes: z.array(z.string())
    })
    .nullable(),
  events: z.array(
    z.object({ kind: z.string(), at: z.string(), actor: z.string().nullable() })
  )
})
export type AdminStore = z.infer<typeof storeSchema>

export const userRowSchema = z.object({
  id: z.uuid(),
  email: z.string().nullable(),
  name: z.string(),
  status: z.enum(['active', 'inactive']),
  verified: z.boolean(),
  createdAt: z.string(),
  lastSignIn: when,
  admin: z.enum(['super_admin', 'admin']).nullable(),
  stores: z.array(
    z.object({
      membershipId: z.uuid(),
      storeId: z.uuid(),
      store: z.string(),
      role: tenantRole,
      status: z.enum(['invited', 'active', 'inactive'])
    })
  )
})
export type UserRow = z.infer<typeof userRowSchema>

export const auditRowSchema = z.object({
  id: z.number(),
  at: z.string(),
  action: z.string(),
  actor: z.string().nullable(),
  storeId: z.uuid().nullable(),
  store: z.string().nullable(),
  target: z.string().nullable(),
  detail: z.record(z.string(), z.unknown())
})
export type AuditRow = z.infer<typeof auditRowSchema>

type Db = NonNullable<Awaited<ReturnType<typeof createClient>>>

async function call<T>(
  schema: z.ZodType<T>,
  ask: (db: Db) => PromiseLike<{ data: unknown; error: unknown }>
): Promise<T | null> {
  const db = await createClient()
  if (!db) return null
  const { data, error } = await ask(db)
  if (error) return null
  const parsed = schema.safeParse(data)
  return parsed.success ? parsed.data : null
}

export const readTeam = () =>
  call(adminTeamSchema, (db) => db.rpc('admin_team'))
export const readStores = () =>
  call(z.array(storeRowSchema), (db) => db.rpc('admin_stores'))
export const readStore = (store: string) =>
  call(storeSchema, (db) => db.rpc('admin_store', { store }))
export const readUsers = (search: string) =>
  call(z.array(userRowSchema), (db) =>
    db.rpc('admin_users', { search: search.slice(0, 200), max_rows: 200 })
  )
export const readAuditLog = (store?: string, beforeId?: number) =>
  call(z.array(auditRowSchema), (db) =>
    db.rpc('admin_audit_log', {
      ...(store ? { store } : {}),
      ...(beforeId ? { before_id: beforeId } : {}),
      max_rows: 100
    })
  )

/** ADM-DASH-001: how many support questions are still open. */
export async function readOpenTickets(): Promise<number | null> {
  const db = await createClient()
  if (!db) return null
  const { count, error } = await db
    .from('support_tickets')
    .select('id', { count: 'exact', head: true })
    .eq('state', 'open')
  return error ? null : count
}

const micro = z.coerce.number()
const accountingAmounts = {
  knownCalls: z.number().optional(),
  estimatedMicro: micro.optional(),
  unclassifiedMicro: micro.optional(),
  unclassifiedCalls: z.number().optional(),
  budgetMicro: micro.optional()
}
export const aiUsageSchema = z.object({
  accounting: z
    .object({
      version: z.literal(1),
      usageMicro: micro,
      estimatedMicro: micro,
      unclassifiedMicro: micro,
      budgetMicro: micro,
      calls: z.number(),
      knownCalls: z.number(),
      unclassifiedCalls: z.number(),
      failed: z.number()
    })
    .optional(),
  days: z.number(),
  since: z.string(),
  cap: z.object({
    capMicro: micro,
    updatedAt: z.string(),
    spentTodayMicro: micro,
    reservedTodayMicro: micro
  }),
  byDay: z.array(
    z.object({
      day: z.string(),
      storesMicro: micro,
      platformMicro: micro,
      usageMicro: micro.optional(),
      ...accountingAmounts
    })
  ),
  byStore: z.array(
    z.object({
      storeId: z.uuid(),
      store: z.string(),
      usageMicro: micro.optional(),
      ...accountingAmounts,
      spentMicro: micro,
      todayMicro: micro,
      calls: z.number(),
      allocationMicro: micro.nullable(),
      usedMicro: micro.nullable(),
      dailyMicro: micro.nullable(),
      plan: z.string().nullable(),
      cycleEnds: z.string().nullable()
    })
  ),
  byFeature: z.array(
    z.object({
      feature: z.string(),
      spentMicro: micro,
      calls: z.number(),
      costMicro: micro.optional(),
      ...accountingAmounts
    })
  ),
  byModel: z.array(
    z.object({
      provider: z.string(),
      model: z.string(),
      runs: z.number(),
      costMicro: micro,
      ...accountingAmounts,
      failed: z.number()
    })
  ),
  byAgent: z.array(
    z.object({
      agent: z.string(),
      runs: z.number(),
      costMicro: micro,
      ...accountingAmounts,
      fallbacks: z.number(),
      failed: z.number()
    })
  )
})
export type AiUsage = z.infer<typeof aiUsageSchema>

export const klaviyoHealthSchema = z.array(
  z.object({
    storeId: z.uuid(),
    store: z.string(),
    status: z.enum(['active', 'paused']),
    key: z
      .object({
        status: z.enum(['active', 'revoked']),
        checkedAt: z.string(),
        account: z.string(),
        missingScopes: z.array(z.string()),
        apiRevision: z.string()
      })
      .nullable(),
    aiConnection: z
      .object({ expiresAt: z.string(), account: z.string() })
      .nullable(),
    history: z
      .object({
        state: z.string(),
        readAt: z.string(),
        live: z.boolean(),
        reason: z.string().nullable(),
        sent: z.number(),
        flows: z.number()
      })
      .nullable(),
    lastFailure: z
      .object({
        kind: z.string(),
        at: z.string(),
        error: z.string().nullable(),
        class: z.string().nullable()
      })
      .nullable(),
    drafts: z.object({
      drafted: z.number(),
      refused: z.number(),
      lastRefusal: z.string().nullable()
    })
  })
)
export type KlaviyoHealth = z.infer<typeof klaviyoHealthSchema>

export const readAiUsage = (days: number) =>
  call(aiUsageSchema, (db) => db.rpc('admin_ai_usage', { days }))
export const readKlaviyoHealth = () =>
  call(klaviyoHealthSchema, (db) => db.rpc('admin_klaviyo_health'))

export const supportVisitsSchema = z.array(
  z.object({
    id: z.uuid(),
    admin: z.string().nullable(),
    mine: z.boolean(),
    reason: z.string(),
    startsAt: z.string(),
    endsAt: z.string(),
    endedAt: z.string().nullable(),
    open: z.boolean()
  })
)
export type SupportVisits = z.infer<typeof supportVisitsSchema>

export const readSupportVisits = (store: string) =>
  call(supportVisitsSchema, (db) => db.rpc('admin_support_visits', { store }))

const purpose = z.enum(['label', 'copy', 'plan', 'review']).nullable()
export const promptsSchema = z.object({
  super: z.boolean(),
  active: z.array(
    z.object({
      agent: z.string(),
      versionId: z.uuid(),
      n: z.number(),
      codeVersion: z.string(),
      purpose,
      updatedAt: z.string(),
      by: z.string().nullable()
    })
  ),
  counts: z.record(z.string(), z.number())
})
export type Prompts = z.infer<typeof promptsSchema>
export const promptSchema = z.object({
  super: z.boolean(),
  activeId: z.uuid().nullable(),
  versions: z.array(
    z.object({
      id: z.uuid(),
      n: z.number(),
      codeVersion: z.string(),
      instructions: z.string(),
      purpose,
      note: z.string().nullable(),
      at: z.string(),
      by: z.string().nullable()
    })
  )
})
export type PromptVersions = z.infer<typeof promptSchema>

/** ADM-PROMPTS: the edits in use, and how many versions each agent has. */
export const readPrompts = () =>
  call(promptsSchema, (db) => db.rpc('admin_prompts'))
/** ADM-PROMPTS: one agent's saved versions, newest first. */
export const readPrompt = (agent: string) =>
  call(promptSchema, (db) => db.rpc('admin_prompt', { agent_name: agent }))

export const billingStatuses = [
  'trial',
  'paying',
  'past_due',
  'free',
  'cancelled'
] as const
export type BillingStatus = (typeof billingStatuses)[number]
export const plansSchema = z.object({
  super: z.boolean(),
  /** GROS-CREDITS-001: what stores pay for AI, and what they bought. */
  credits: z.object({
    /** Credits charged per 100 of real AI cost: 200 is twice. */
    markupPercent: z.number(),
    revision: z.number(),
    /** Real card payments in the last 30 days, in cents. */
    soldMinor: z.number()
  }),
  plans: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      revision: z.number(),
      priceMinor: z.number(),
      currency: z.string(),
      cycleDays: z.number(),
      allocationMicro: micro,
      dailyMicro: micro,
      emailsPerMonth: z.number().nullable(),
      trialDays: z.number(),
      description: z.string().nullable(),
      active: z.boolean(),
      isDefault: z.boolean(),
      stores: z.number()
    })
  ),
  stores: z.array(
    z.object({
      storeId: z.uuid(),
      store: z.string(),
      storeStatus: z.string(),
      cycleId: z.uuid().nullable(),
      planId: z.uuid().nullable(),
      plan: z.string().nullable(),
      priceMinor: z.number().nullable(),
      billing: z.enum(billingStatuses).nullable(),
      trialEndsAt: z.string().nullable(),
      note: z.string().nullable(),
      cycleStarts: z.string().nullable(),
      cycleEnds: z.string().nullable(),
      emailsUsed: z.number(),
      emailsLimit: z.number().nullable(),
      /** The cycle's free credits. */
      aiUsedMicro: micro.nullable(),
      aiAllocationMicro: micro.nullable(),
      /** Bought and added credits left. */
      boughtMicro: micro,
      /** Times credits were added or removed: refuses a stale page. */
      creditEntries: z.number()
    })
  )
})
export type Plans = z.infer<typeof plansSchema>

/** ADM-PLANS: every plan, and every store's plan, billing and usage. */
export const readPlans = () => call(plansSchema, (db) => db.rpc('admin_plans'))

/** CREDITS-002: what each kind of work cost GROS beside the credits it took. */
export const creditCostsSchema = z.array(
  z.object({
    kind: z.enum(creditKinds),
    jobs: z.number(),
    creditsMicro: micro,
    costMicro: micro
  })
)
export type CreditCosts = z.infer<typeof creditCostsSchema>
export const readCreditCosts = () =>
  call(creditCostsSchema, (db) =>
    creditRpc(db)('admin_credit_costs', { days: 30 })
  )
