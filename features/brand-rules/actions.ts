'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionResult } from '@/components/gros/action'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { untyped } from '@/features/popups/data'
import { defaultBrandPresentation } from '@/lib/branding/presentation'
import { createClient } from '@/lib/supabase/server'
import { readOwnerRules } from './store'
import {
  cleanWords,
  hasWord,
  maxRuleLength,
  quotedWords,
  ruleOfferSchema,
  type RuleOffer
} from './words'

/**
 * The owner's own do's and don'ts (BRAND-RULES-001). Only the workspace's
 * owner; the database checks it again and refuses a stale page (PT409).
 */
const ownerOnly = 'Only the workspace owner can change this.'
const signedOut = 'Please sign in again. Nothing was changed.'
const reload = 'Reload the page and try again.'

const text = z
  .string()
  .transform((v) => v.replace(/\s+/g, ' ').trim())
  .pipe(z.string().min(5).max(maxRuleLength))
const form = z.object({
  request: z.uuid(),
  kind: z.enum(['do', 'dont']),
  text,
  rule: z.uuid().nullish(),
  revision: z.coerce.number().int().min(1).nullish()
})

type Failure = { code?: string; message?: string; details?: string } | null

async function owner() {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner') return { error: ownerOnly }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo') return { error: signedOut }
  return { db, tenantId: context.tenantId }
}

function refused(error: NonNullable<Failure>) {
  if (error.code === '42501') return ownerOnly
  if (error.code === 'PT409')
    return error.details === 'too_many_rules'
      ? 'You have 40 rules. Remove one first.'
      : error.details === 'same_rule'
        ? 'You have this rule already.'
        : error.details === 'answered'
          ? 'This was answered in another window. Look in Brand, Do’s and don’ts.'
          : 'This rule changed in another window. Reload the page and try again.'
  return 'That could not be saved. Try again.'
}

function refresh() {
  revalidatePath('/brand')
  revalidatePath('/brand/rules')
}

/** The Save of a new rule, or of one he is changing. */
export async function saveRule(
  _state: ActionResult,
  data: FormData
): Promise<ActionResult> {
  const me = await owner()
  if ('error' in me) return me
  const typed = Object.fromEntries(data)
  const parsed = form.safeParse(typed)
  if (!parsed.success)
    return {
      error: text.safeParse(typed.text).success
        ? reload
        : `Write a rule of 5 to ${maxRuleLength} characters.`
    }
  const { request, kind, text: rule, rule: id, revision } = parsed.data
  let blocked = quotedWords(kind, rule)
  let error: Failure
  if (id && revision) {
    // Words blocked from a chat stay blocked while the rule still has them.
    const before = await readOwnerRules(me.db, me.tenantId).catch(() => null)
    if (!before) return { error: 'That could not be saved. Try again.' }
    const kept = before.find((r) => r.id === id)?.words ?? []
    if (kind === 'dont')
      blocked = cleanWords([
        ...blocked,
        ...kept.filter((w) => hasWord(rule, w))
      ])
    ;({ error } = await untyped(me.db).rpc('edit_owner_rule', {
      t: me.tenantId,
      rule: id,
      expected_revision: revision,
      rule_kind: kind,
      rule_text: rule,
      blocked
    }))
  } else
    ({ error } = await untyped(me.db).rpc('save_owner_rule', {
      t: me.tenantId,
      request,
      rule_kind: kind,
      rule_text: rule,
      blocked,
      said: '',
      keep: true
    }))
  if (error) return { error: refused(error) }
  refresh()
  return { message: 'Saved. Every new email follows it.' }
}

/** Remove: no new email follows it any more. */
export async function removeRule(
  _state: ActionResult,
  data: FormData
): Promise<ActionResult> {
  const me = await owner()
  if ('error' in me) return me
  const parsed = z
    .object({ rule: z.uuid(), revision: z.coerce.number().int().min(1) })
    .safeParse(Object.fromEntries(data))
  if (!parsed.success) return { error: reload }
  const { error } = await me.db.rpc('retire_memory_rule', {
    t: me.tenantId,
    rule: parsed.data.rule,
    expected_revision: parsed.data.revision
  })
  if (error) return { error: refused(error) }
  refresh()
  return {
    message: `Removed. ${defaultBrandPresentation.assistantName} no longer follows it.`
  }
}

/** His answer to a rule offered in a chat: keep it, or only this time. */
export async function answerRuleOffer(
  offer: RuleOffer,
  keep: boolean
): Promise<{ error?: string }> {
  const me = await owner()
  if ('error' in me) return { error: me.error }
  const parsed = ruleOfferSchema.safeParse(offer)
  if (!parsed.success || typeof keep !== 'boolean') return { error: reload }
  const { id, kind, rule, words } = parsed.data
  const { error } = await untyped(me.db).rpc('save_owner_rule', {
    t: me.tenantId,
    request: id,
    rule_kind: kind,
    rule_text: rule,
    blocked: kind === 'dont' ? cleanWords(words) : [],
    // Words from a private chat stay there (GROS-PRIV-002).
    said: '',
    keep
  })
  if (error) return { error: refused(error) }
  if (keep) refresh()
  return {}
}
