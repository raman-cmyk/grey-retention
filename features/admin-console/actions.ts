'use server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import type { Route } from 'next'
import { z } from 'zod'
import type { ActionResult } from '@/components/gros/action'
import { cookies } from 'next/headers'
import {
  activeTenantCookieName,
  requireRequestContext
} from '@/features/auth/application/request-context'
import { getServerEnvironment } from '@/lib/env/server'
import { createClient } from '@/lib/supabase/server'
import { emailAdminInvite, emailStoreInvite } from '@/features/gros-emails/send'
import { blockTypes } from '@/features/blocks/catalog'
import { editableAgent } from './agents'
import { tierModels } from './tiers'
import { adminRoleLabel, refusal, storeRoleLabel } from './words'

/**
 * ADM-CONSOLE: the admin team, stores and users. Each action checks the
 * admin session first, checks its input, then calls one admin command;
 * the database checks the admin again (and the super admin where only a
 * super admin may act) and writes the admin log. An invite is saved, then
 * emailed when email sending is set up (EMAIL-SET-001); each answer says
 * which.
 */
type Rpc = (
  fn: string,
  args?: Record<string, unknown>
) => PromiseLike<{
  data: unknown
  error: { code?: string; message?: string } | null
}>

async function adminSession() {
  await requireRequestContext('admin')
  const db = await createClient()
  if (!db || getServerEnvironment().AUTH_MODE === 'demo') return null
  return db.rpc.bind(db) as unknown as Rpc
}

const signInAgain: ActionResult = { error: 'Please sign in again.' }
const text = (form: FormData, key: string) => {
  const v = form.get(key)
  return typeof v === 'string' ? v : ''
}
const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Write a full email address.').max(254))
const adminRole = z.enum(['super_admin', 'admin'], 'Choose a role.')
const storeRole = z.enum(['owner', 'admin', 'staff'], 'Choose a role.')
const id = z.uuid()

const refresh = (...paths: string[]) => {
  for (const p of ['/admin/team', '/admin/log', ...paths]) revalidatePath(p)
}

/** Calls one admin command; its answer's data for the callers that need it. */
async function call(
  fn: string,
  args: Record<string, unknown>,
  paths: string[] = []
): Promise<{ error?: string; data?: unknown }> {
  const rpc = await adminSession()
  if (!rpc) return { error: signInAgain.error }
  const { data, error } = await rpc(fn, args)
  if (error) return { error: refusal(error) }
  refresh(...paths)
  return { data }
}

async function run(
  fn: string,
  args: Record<string, unknown>,
  done: string,
  paths: string[] = []
): Promise<ActionResult> {
  const { error } = await call(fn, args, paths)
  return error ? { error } : { message: done }
}

const notEmailed = {
  off: 'Email sending is not switched on',
  failed: 'The email did not go out'
}

export async function inviteAdmin(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const v = z
    .object({ email, role: adminRole })
    .safeParse({ email: text(form, 'email'), role: text(form, 'role') })
  if (!v.success)
    return { error: v.error.issues[0]?.message ?? 'Check the invite.' }
  const { error, data } = await call('invite_platform_admin', v.data)
  if (error) return { error }
  const role = adminRoleLabel[v.data.role]
  const emailed = id.safeParse(data).success
    ? await emailAdminInvite({
        to: v.data.email,
        role,
        invite: data as string
      })
    : 'failed'
  return {
    message:
      emailed === 'sent'
        ? `Invite emailed to ${v.data.email} as ${role}.`
        : `Invite saved for ${v.data.email} as ${role}. ${notEmailed[emailed]}, so tell them yourself: they create an account with this email, then sign in at /admin/login.`
  }
}

export async function cancelAdminInvite(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const v = id.safeParse(form.get('id'))
  if (!v.success) return { error: 'Reload the page and try again.' }
  const answer = await run(
    'revoke_platform_admin_invite',
    { invite: v.data },
    'Invite cancelled.'
  )
  return answer
}

export async function changeAdmin(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const v = z
    .object({
      profile: id,
      role: adminRole,
      active: z.enum(['true', 'false']).transform((x) => x === 'true')
    })
    .safeParse({
      profile: form.get('profile'),
      role: form.get('role'),
      active: form.get('active')
    })
  if (!v.success) return { error: 'Reload the page and try again.' }
  const answer = await run(
    'change_platform_admin',
    v.data,
    v.data.active
      ? `Saved: now ${adminRoleLabel[v.data.role]}.`
      : 'Switched off the admin team. They can no longer open admin.'
  )
  return answer
}

const slugRule = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    'Use lowercase letters, numbers and hyphens for the store address.'
  )
  .max(60)
const timezone = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine((tz) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: tz })
      return true
    } catch {
      return false
    }
  }, 'Choose a time zone such as Europe/London.')
const storeName = z
  .string()
  .trim()
  .min(2, 'Write a store name of at least 2 letters.')
  .max(120)

export async function createStore(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const v = z
    .object({
      name: storeName,
      slug: slugRule,
      timezone,
      owner_email: email
    })
    .safeParse({
      name: text(form, 'name'),
      slug: text(form, 'slug'),
      timezone: text(form, 'timezone') || 'UTC',
      owner_email: text(form, 'owner')
    })
  if (!v.success)
    return { error: v.error.issues[0]?.message ?? 'Check the store.' }
  const answer = await call('admin_create_store', v.data, ['/admin/clients'])
  if (answer.error) return { error: answer.error }
  const store = id.safeParse(answer.data)
  if (!store.success) return { message: 'Store created.' }
  // Only someone without an account was invited; an owner who has one was
  // added, and then there is no invite to email.
  await emailStoreInvite(
    { store: store.data, email: v.data.owner_email },
    storeRoleLabel
  )
  redirect(`/admin/clients/${store.data}?created=1` as Route)
}

export async function updateStore(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const v = z
    .object({
      store: id,
      name: storeName,
      timezone,
      status: z.enum(['active', 'paused'])
    })
    .safeParse({
      store: form.get('store'),
      name: text(form, 'name'),
      timezone: text(form, 'timezone'),
      status: form.get('status')
    })
  if (!v.success)
    return { error: v.error.issues[0]?.message ?? 'Check the store.' }
  const answer = await run(
    'admin_update_store',
    v.data,
    v.data.status === 'paused'
      ? 'Saved. The store is paused: its people cannot open it until you reopen it.'
      : 'Saved.',
    ['/admin/clients', `/admin/clients/${v.data.store}`]
  )
  return answer
}

export async function addMember(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const v = z.object({ store: id, email, role: storeRole }).safeParse({
    store: form.get('store'),
    email: text(form, 'email'),
    role: form.get('role')
  })
  if (!v.success)
    return { error: v.error.issues[0]?.message ?? 'Check the person.' }
  const answer = await call('admin_add_member', v.data, [
    '/admin/clients',
    `/admin/clients/${v.data.store}`,
    '/admin/users'
  ])
  if (answer.error) return { error: answer.error }
  const label = storeRoleLabel[v.data.role]
  if (answer.data === 'added')
    return { message: `${v.data.email} is now ${label} of this store.` }
  const emailed = await emailStoreInvite(v.data, storeRoleLabel)
  return {
    message:
      emailed === 'sent'
        ? `Invite emailed to ${v.data.email} as ${label}.`
        : `Invite saved for ${v.data.email} as ${label}. ${notEmailed[emailed]}, so tell them yourself: they sign up with this email and accept the invite.`
  }
}

export async function changeMember(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const v = z
    .object({
      membership: id,
      role: storeRole,
      status: z.enum(['active', 'inactive']),
      store: id
    })
    .safeParse({
      membership: form.get('membership'),
      role: form.get('role'),
      status: form.get('status'),
      store: form.get('store')
    })
  if (!v.success) return { error: 'Reload the page and try again.' }
  const { store, ...args } = v.data
  const answer = await run(
    'admin_change_member',
    args,
    args.status === 'inactive'
      ? 'Switched off this store. Their account stays.'
      : `Saved: now ${storeRoleLabel[args.role]}.`,
    ['/admin/clients', `/admin/clients/${store}`, '/admin/users']
  )
  return answer
}

export async function changeInvite(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const v = z
    .object({
      invite: id,
      renew: z.enum(['true', 'false']).transform((x) => x === 'true'),
      store: id
    })
    .safeParse({
      invite: form.get('invite'),
      renew: form.get('renew'),
      store: form.get('store')
    })
  if (!v.success) return { error: 'Reload the page and try again.' }
  const { store, ...args } = v.data
  const answer = await run('admin_change_invite', args, 'Invite cancelled.', [
    '/admin/clients',
    `/admin/clients/${store}`
  ])
  if (answer.error || !args.renew) return answer
  const emailed = await emailStoreInvite(
    { store, invite: args.invite },
    storeRoleLabel
  )
  return {
    message: `Invite renewed for 7 more days. ${emailed === 'sent' ? 'It was emailed again.' : 'No email was sent.'}`
  }
}

export async function setUserStatus(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const v = z
    .object({ person: id, status: z.enum(['active', 'inactive']) })
    .safeParse({ person: form.get('person'), status: form.get('status') })
  if (!v.success) return { error: 'Reload the page and try again.' }
  const answer = await run(
    'admin_set_user_status',
    v.data,
    v.data.status === 'inactive'
      ? 'Account switched off. They cannot open GROS until you switch it back on.'
      : 'Account switched back on.',
    ['/admin/users', '/admin/clients']
  )
  return answer
}

export async function setAiDailyCap(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const v = z.coerce
    .number('Write the cap in dollars, such as 2.50.')
    .min(0.01, 'The cap is at least $0.01.')
    .max(1000, 'The cap is at most $1,000 a day.')
    .refine(
      (d) => Math.abs(d * 100 - Math.round(d * 100)) < 1e-6,
      'Write the cap in whole cents, such as 2.50.'
    )
    .safeParse(text(form, 'dollars').replace(/[$,\s]/g, ''))
  if (!v.success)
    return { error: v.error.issues[0]?.message ?? 'Check the cap.' }
  const cap = Math.round(v.data * 100) * 10_000
  return run(
    'admin_set_ai_daily_cap',
    { cap },
    `Saved. GROS's own AI now stops at $${(cap / 1_000_000).toFixed(2)} a day.`,
    ['/admin/ai']
  )
}

/**
 * ADM-SUPPORT: opens the store as GROS support for 1, 4 or 24 hours, then
 * switches the app to it. The visit acts as Staff and ends by itself.
 */
export async function startSupport(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const v = z
    .object({
      store: id,
      hours: z.coerce
        .number()
        .refine((h) => [1, 4, 24].includes(h), 'Choose how long.'),
      reason: z
        .string()
        .trim()
        .min(3, 'Say why, so the store can see it.')
        .max(300, 'Keep the reason under 300 letters.')
    })
    .safeParse({
      store: form.get('store'),
      hours: form.get('hours'),
      reason: text(form, 'reason')
    })
  if (!v.success)
    return { error: v.error.issues[0]?.message ?? 'Check the visit.' }
  const answer = await call('admin_start_support', v.data, [
    `/admin/clients/${v.data.store}`
  ])
  if (answer.error) return { error: answer.error }
  const ends = Date.parse(String(answer.data))
  const seconds = Number.isNaN(ends)
    ? v.data.hours * 60 * 60
    : Math.ceil((ends - Date.now()) / 1000)
  const jar = await cookies()
  jar.set(activeTenantCookieName, v.data.store, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: Math.max(60, seconds)
  })
  redirect('/home')
}

/** ADM-SUPPORT: ends the admin's own visit and goes back to the store page. */
export async function endSupport(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const store = id.safeParse(form.get('store'))
  if (!store.success) return { error: 'Reload the page and try again.' }
  const answer = await call('admin_end_support', { store: store.data }, [
    `/admin/clients/${store.data}`
  ])
  if (answer.error) return { error: answer.error }
  const jar = await cookies()
  if (jar.get(activeTenantCookieName)?.value === store.data)
    jar.delete(activeTenantCookieName)
  redirect(`/admin/clients/${store.data}` as Route)
}

const tier = z.enum(['label', 'copy', 'plan', 'review'])
/** The version the page showed in use: null for the code, undefined if bad. */
const shownVersion = (form: FormData) => {
  const raw = text(form, 'shown')
  if (!raw) return null
  const v = id.safeParse(raw)
  return v.success ? v.data : undefined
}

/**
 * ADM-PROMPTS: saves new instructions (and maybe another model tier) for
 * one agent and puts them in use. Saved against the agent's code version,
 * so a later code change stops the edit until it is saved again.
 */
export async function savePrompt(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const agent = editableAgent(text(form, 'agent'))
  if (!agent) return { error: 'This agent cannot be edited here.' }
  if (text(form, 'codeVersion') !== agent.codeVersion)
    return {
      error:
        'This prompt changed since you opened it. Reload before saving or switching versions.'
    }
  const v = z
    .object({
      instructions: z
        .string()
        .trim()
        .min(20, 'Write at least 20 letters of instructions.')
        .max(40000, 'Keep the instructions under 40,000 letters.'),
      purpose: z.union([z.literal(''), tier], 'Choose a model tier.'),
      note: z.string().trim().max(300, 'Keep the note under 300 letters.')
    })
    .safeParse({
      instructions: text(form, 'instructions').replace(/\r\n/g, '\n'),
      purpose: text(form, 'purpose'),
      note: text(form, 'note')
    })
  if (!v.success)
    return { error: v.error.issues[0]?.message ?? 'Check the instructions.' }
  if (v.data.purpose && agent.tierFixed)
    return { error: 'This agent’s tier is set in code for each call.' }
  if (
    v.data.purpose &&
    !tierModels().find((t) => t.tier === v.data.purpose)?.ready
  )
    return {
      error: 'That tier’s model is not in the price list. Choose another.'
    }
  const shown = shownVersion(form)
  if (shown === undefined) return { error: 'Reload the page and try again.' }
  const answer = await call(
    'admin_save_prompt',
    {
      agent_name: agent.key,
      code_version: agent.codeVersion,
      instructions: v.data.instructions,
      purpose: v.data.purpose || null,
      note: v.data.note || null,
      shown
    },
    ['/admin/prompts', `/admin/prompts/${agent.key}`]
  )
  if (answer.error) return { error: answer.error }
  return {
    message: `Saved as version ${String(answer.data)}. The ${agent.label} uses it from its next run (within a minute).`
  }
}

/** ADM-PROMPTS: uses a saved version again, or the instructions in code. */
export async function usePrompt(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const agent = editableAgent(text(form, 'agent'))
  if (!agent) return { error: 'This agent cannot be edited here.' }
  if (text(form, 'codeVersion') !== agent.codeVersion)
    return {
      error:
        'This prompt changed since you opened it. Reload before saving or switching versions.'
    }
  const raw = text(form, 'version')
  const version = raw ? id.safeParse(raw) : null
  const shown = shownVersion(form)
  if ((version && !version.success) || shown === undefined)
    return { error: 'Reload the page and try again.' }
  return run(
    'admin_use_prompt',
    { agent_name: agent.key, version: version?.data ?? null, shown },
    version
      ? `The ${agent.label} now uses this version (from its next run).`
      : `The ${agent.label} now uses the instructions in code again.`,
    ['/admin/prompts', `/admin/prompts/${agent.key}`]
  )
}

const billing = z.enum(
  ['trial', 'paying', 'past_due', 'free', 'cancelled'],
  'Choose a billing status.'
)
const dollarsToMinor = (label: string, max: number) => {
  const Label = label[0].toUpperCase() + label.slice(1)
  return z.coerce
    .number(`Write ${label} in dollars with a dot, such as 49.00.`)
    .min(0, `${Label} cannot be below $0.`)
    .max(max, `${Label} is at most $${max.toLocaleString('en')}.`)
    .refine(
      (d) => Math.abs(d * 100 - Math.round(d * 100)) < 1e-6,
      `Write ${label} in whole cents.`
    )
    .transform((d) => Math.round(d * 100))
}
const whole = (min: number, max: number, words: string) =>
  z.coerce.number(words).int(words).min(min, words).max(max, words)
/** A dollar amount as typed: "$49.00" is fine; a comma is refused
 * ("49,99" must not become $4,999), and empty stays empty. */
const money = (form: FormData, key: string) => {
  const v = text(form, key).replace(/[$\s]/g, '')
  if (!v) return undefined
  return v.includes(',') ? 'comma' : v
}
const count = (form: FormData, key: string) =>
  text(form, key).trim() || undefined

/**
 * ADM-PLANS: creates or changes a plan. Running cycles keep the plan as it
 * was; stores get the change at their next cycle. Plan payments are not
 * connected.
 */
export async function savePlan(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const v = z
    .object({
      plan: z.union([z.literal(''), id]),
      revision: z.union([z.literal(''), z.coerce.number().int()]),
      name: z
        .string()
        .trim()
        .min(2, 'Give the plan a name.')
        .max(80, 'Keep the name under 80 letters.'),
      price: dollarsToMinor('the price', 100000),
      cycleDays: whole(1, 366, 'A cycle is 1 to 366 days.'),
      budget: dollarsToMinor('the free amount', 1000).refine(
        (c) => c >= 1,
        'The free amount is at least $0.01.'
      ),
      daily: dollarsToMinor('the daily limit', 1000).refine(
        (c) => c >= 1,
        'The daily limit is at least $0.01.'
      ),
      emails: z.union([
        z.literal(''),
        whole(1, 1000, 'Emails a cycle: 1 to 1,000, or empty for no limit.')
      ]),
      trialDays: whole(0, 90, 'A trial is 0 to 90 days.'),
      description: z
        .string()
        .trim()
        .max(300, 'Keep the description under 300 letters.'),
      active: z.enum(['yes', 'no'])
    })
    .refine((p) => p.daily <= p.budget, {
      message: 'The daily limit cannot be above the free credits.'
    })
    .safeParse({
      plan: text(form, 'plan'),
      revision: text(form, 'revision'),
      name: text(form, 'name'),
      price: money(form, 'price'),
      cycleDays: count(form, 'cycleDays'),
      budget: money(form, 'budget'),
      daily: money(form, 'daily'),
      emails: text(form, 'emails').trim(),
      trialDays: count(form, 'trialDays') ?? '0',
      description: text(form, 'description'),
      active: text(form, 'active') || 'yes'
    })
  if (!v.success)
    return { error: v.error.issues[0]?.message ?? 'Check the plan.' }
  const p = v.data
  const answer = await call(
    'admin_save_plan',
    {
      plan: p.plan || null,
      revision: p.revision === '' ? null : p.revision,
      plan_name: p.name,
      price_minor: p.price,
      cycle_days: p.cycleDays,
      allocation_micro: p.budget * 10_000,
      daily_micro: p.daily * 10_000,
      emails_per_month: p.emails === '' ? null : p.emails,
      trial_days: p.trialDays,
      description: p.description || null,
      active: p.active === 'yes'
    },
    ['/admin/plans']
  )
  if (answer.error) return { error: answer.error }
  return {
    message: p.plan
      ? `Saved ${p.name}. Stores on it get the change at their next cycle.`
      : `Created ${p.name}.`
  }
}

const storeBillingForm = (form: FormData, planTrial = false) =>
  z
    .object({
      store: id,
      billing,
      trialDays: z.union([
        z.literal(''),
        whole(1, 90, 'A trial is 1 to 90 days.')
      ]),
      note: z.string().trim().max(300, 'Keep the note under 300 letters.')
    })
    .refine((b) => planTrial || b.billing !== 'trial' || b.trialDays !== '', {
      message: 'Say how many days the trial runs.'
    })
    .safeParse({
      store: form.get('store'),
      billing: text(form, 'billing'),
      trialDays: text(form, 'trialDays').trim(),
      note: text(form, 'note')
    })

/**
 * ADM-PLANS: puts a store on a plan. A new cycle starts now with the
 * plan's limits (emails and free credits), and the billing status is set.
 */
export async function setStorePlan(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const plan = id.safeParse(form.get('plan'))
  if (!plan.success) return { error: 'Choose a plan.' }
  const cycle = text(form, 'cycle')
  const shown = cycle ? id.safeParse(cycle) : null
  if (shown && !shown.success)
    return { error: 'Reload the page and try again.' }
  // An empty trial length means the plan's own trial.
  const v = storeBillingForm(form, true)
  if (!v.success)
    return { error: v.error.issues[0]?.message ?? 'Check the plan.' }
  return run(
    'admin_set_store_plan',
    {
      store: v.data.store,
      plan: plan.data,
      billing: v.data.billing,
      trial_days: v.data.trialDays === '' ? null : v.data.trialDays,
      note: v.data.note || null,
      shown_cycle: shown?.data ?? null
    },
    'Saved. A new cycle started now with this plan’s limits.',
    ['/admin/plans', `/admin/clients/${v.data.store}`]
  )
}

/** ADM-PLANS: changes only the billing status; the cycle keeps running. */
export async function setStoreBilling(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const v = storeBillingForm(form)
  if (!v.success)
    return { error: v.error.issues[0]?.message ?? 'Check the status.' }
  return run(
    'admin_set_store_billing',
    {
      store: v.data.store,
      billing: v.data.billing,
      trial_days: v.data.trialDays === '' ? null : v.data.trialDays,
      note: v.data.note || null
    },
    'Billing status saved.',
    ['/admin/plans', `/admin/clients/${v.data.store}`]
  )
}

/** GROS-CREDITS-001: how many dollars of credits $1 of real AI uses. */
export async function setCreditRate(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const v = z
    .object({
      rate: dollarsToMinor('the rate', 10).refine(
        (percent) => percent >= 100,
        'The rate is at least $1.00: below it, GROS loses money.'
      ),
      revision: z.coerce.number().int()
    })
    .safeParse({ rate: money(form, 'rate'), revision: text(form, 'revision') })
  if (!v.success)
    return { error: v.error.issues[0]?.message ?? 'Check the rate.' }
  return run(
    'admin_set_credit_markup',
    // Dollars in cents are the same number as a percent of real cost.
    { markup: v.data.rate, shown_revision: v.data.revision },
    'Rate saved. New AI work uses it from now on.',
    ['/admin/plans']
  )
}

/**
 * GROS-CREDITS-001: adds credits by hand (a gift, a payment outside
 * Stripe), or removes some after a refund made in Stripe.
 */
export async function adjustCredits(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const v = z
    .object({
      store: id,
      direction: z.enum(['add', 'remove'], 'Choose add or remove.'),
      amount: dollarsToMinor('the amount', 1000).refine(
        (c) => c >= 1,
        'The amount is at least $0.01.'
      ),
      reason: z
        .string()
        .trim()
        .min(3, 'Say why, so the next admin knows.')
        .max(300, 'Keep the reason under 300 letters.'),
      entries: z.coerce.number().int().min(0)
    })
    .safeParse({
      store: form.get('store'),
      direction: text(form, 'direction'),
      amount: money(form, 'amount'),
      reason: text(form, 'reason'),
      entries: text(form, 'entries')
    })
  if (!v.success)
    return { error: v.error.issues[0]?.message ?? 'Check the credits.' }
  const { store, direction, amount, reason, entries } = v.data
  return run(
    'admin_adjust_credits',
    {
      store,
      amount_micro: (direction === 'add' ? 1 : -1) * amount * 10_000,
      reason,
      shown_entries: entries
    },
    direction === 'add' ? 'Credits added.' : 'Credits removed.',
    ['/admin/plans', `/admin/clients/${store}`]
  )
}

/** The page's copy of when a block last changed (refuses a stale page). */
const shownAt = z.iso.datetime({ offset: true })

/**
 * ADM-TEMPLATES: retires a shared block for every store (with a reason),
 * or brings it back. A retired block is never picked for a new email.
 */
export async function retireBlock(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const v = z
    .object({
      block: id,
      retire: z.enum(['yes', 'no']),
      reason: z.string().trim().max(300, 'Keep the reason under 300 letters.'),
      shown: shownAt
    })
    .refine((b) => b.retire === 'no' || b.reason.length >= 3, {
      message: 'Say why, so the next admin knows.'
    })
    .safeParse({
      block: form.get('block'),
      retire: text(form, 'retire'),
      reason: text(form, 'reason'),
      shown: text(form, 'shown')
    })
  if (!v.success)
    return {
      error:
        v.error.issues.find((i) => i.path.length === 0)?.message ??
        (v.error.issues[0]?.path[0] === 'reason'
          ? v.error.issues[0].message
          : 'Reload the page and try again.')
    }
  const retire = v.data.retire === 'yes'
  return run(
    'admin_retire_block',
    {
      block: v.data.block,
      retire,
      why: retire ? v.data.reason : null,
      shown: v.data.shown
    },
    retire
      ? 'Retired. No store gets this block in a new email.'
      : 'Back in use. Stores can get this block again.',
    ['/admin/templates']
  )
}

/** ADM-TEMPLATES: fixes a shared block's section type (its kind stays). */
export async function fixBlock(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const v = z
    .object({
      block: id,
      family: z.enum(blockTypes, 'Choose a section type.'),
      shown: shownAt
    })
    .safeParse({
      block: form.get('block'),
      family: text(form, 'family'),
      shown: text(form, 'shown')
    })
  if (!v.success)
    return {
      error:
        v.error.issues[0]?.path[0] === 'family'
          ? v.error.issues[0].message
          : 'Reload the page and try again.'
    }
  return run(
    'admin_fix_block',
    {
      block: v.data.block,
      new_family: v.data.family,
      shown: v.data.shown
    },
    'Saved. The block now has this section type.',
    ['/admin/templates']
  )
}
