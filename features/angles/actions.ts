'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionResult } from '@/components/gros/action'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { logger } from '@/lib/logger'
import { createClient } from '@/lib/supabase/server'
import { angleCode, oncePerStored, readAdsPaste } from './ads-paste'
import { angleDb } from './store'
import { maxAngles } from './view'
import {
  angleProblem,
  angleProblemWords,
  kindInWords,
  nicheProblem,
  plainLine
} from './words'

/** The signed-in owner and his own database access, or why not. */
async function owner() {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner')
    return { error: 'Only the workspace owner can decide on angles.' } as const
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Sign in through Supabase to change your angles.' } as const
  return { db, tenantId: context.tenantId } as const
}

function done(message: string): ActionResult {
  revalidatePath('/brand/angles')
  revalidatePath('/brand')
  revalidatePath('/setup')
  return { message }
}

/** The words and the niche he typed, checked, or why they cannot be used. */
function typedAngle(form: FormData) {
  const words = plainLine(String(form.get('words') ?? ''))
  const niche = plainLine(String(form.get('niche') ?? ''))
  const problem = angleProblem(words)
  if (problem) return { error: angleProblemWords[problem] }
  if (niche && nicheProblem(niche))
    return {
      error:
        'Say who it is only for in a few plain words, without a medical condition. Leave it empty when it fits everyone.'
    }
  return { words, niche, kind: kindInWords(words) }
}
const tooMany = `You already approved ${maxAngles} angles. Press Not us on one first.`

/** UI-BRAND-12: an angle in his own words: approved because he wrote it. */
export async function addOwnAngle(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const typed = typedAngle(form)
  if ('error' in typed) return { error: typed.error }
  const who = await owner()
  if ('error' in who) return who
  const { error } = await angleDb(who.db).rpc('add_own_angle', {
    t: who.tenantId,
    own_words: typed.words,
    own_niche: typed.niche || null,
    own_kind: typed.kind ?? null
  })
  if (error?.details === 'angle_limit') return { error: tooMany }
  if (error?.details === 'angle_known')
    return { error: 'You already approved this angle.' }
  if (error) {
    logger.warn('Own angle not saved', { code: error.code })
    return { error: 'This was not saved. Try again in a minute.' }
  }
  return done('Added.')
}

const decision = z.object({
  id: z.uuid(),
  revision: z.coerce.number().int().positive(),
  decision: z.enum(['approve', 'reject', 'edit'])
})

/** Approve, Edit or Not us, on exactly the version the owner sees. */
export async function decideAngle(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const input = decision.safeParse(Object.fromEntries(form))
  if (!input.success)
    return { error: 'Open this page again and try once more.' }
  const who = await owner()
  if ('error' in who) return who
  const { id, revision } = input.data
  const m = angleDb(who.db)
  let edit: {
    new_words: string
    new_niche: string
    new_kind?: string
  } | null = null
  if (input.data.decision === 'edit') {
    const typed = typedAngle(form)
    if ('error' in typed) return typed
    const { words, niche, kind } = typed
    edit = {
      new_words: words,
      new_niche: niche,
      ...(kind ? { new_kind: kind } : {})
    }
  } else if (input.data.decision === 'approve') {
    // The stored words are checked again: nothing unsafe is ever approved,
    // and nothing that could not be checked.
    const stored = await m
      .from('brand_angles')
      .select('words,niche')
      .eq('tenant_id', who.tenantId)
      .eq('id', id)
      .maybeSingle()
    if (stored.error || !stored.data)
      return { error: 'Open this page again and try once more.' }
    const { words, niche } = stored.data
    const problem = angleProblem(words) ?? (niche ? nicheProblem(niche) : null)
    if (problem)
      return { error: `Edit it first. ${angleProblemWords[problem]}` }
  }
  const { error } = await m.rpc('decide_brand_angle', {
    angle: id,
    expected_revision: revision,
    decision: input.data.decision,
    ...edit
  })
  if (error) {
    if (error.details === 'angle_limit') return { error: tooMany }
    if (error.code === 'PT409') {
      revalidatePath('/brand/angles')
      return { error: 'This angle just changed. Check it and try again.' }
    }
    logger.warn('Angle decision not saved', { code: error.code })
    return { error: 'This was not saved. Try again in a minute.' }
  }
  return done(
    { approve: 'Approved.', reject: 'Removed.', edit: 'Saved.' }[
      input.data.decision
    ]
  )
}

/** What the owner pasted from Claude: checked here, then only suggested. */
export async function saveAdsAnswer(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const who = await owner()
  if ('error' in who) return who
  const brand = await who.db
    .from('brand_profiles')
    .select('brand_name,domain')
    .eq('tenant_id', who.tenantId)
    .maybeSingle()
  if (brand.error)
    return { error: 'This was not saved. Try again in a minute.' }
  if (!brand.data?.domain?.trim())
    return { error: 'Save your website on Brand first.' }
  const answer = readAdsPaste(String(form.get('answer') ?? ''), {
    code: angleCode(who.tenantId),
    name: brand.data.brand_name,
    domain: brand.data.domain
  })
  if (!answer.ok) return { error: answer.error }
  const { read } = answer
  const stored = await angleDb(who.db)
    .from('brand_angles')
    .select('found_key,words')
    .eq('tenant_id', who.tenantId)
    .order('created_at')
    .limit(1_000)
  if (stored.error)
    return { error: 'This was not saved. Try again in a minute.' }
  const { data, error } = await angleDb(who.db).rpc('record_ad_angles', {
    t: who.tenantId,
    source: read.source,
    currency: read.currency,
    read_from: read.from,
    read_to: read.to,
    angles: oncePerStored(read.angles, stored.data)
  })
  if (error) {
    logger.warn('Ad angles not saved', { code: error.code })
    return { error: 'This was not saved. Try again in a minute.' }
  }
  return done(
    [
      `${data} ${data === 1 ? 'angle' : 'angles'} read from your ads.`,
      data < read.angles.length
        ? `${read.angles.length - data} not added: you refused it before, it is one of your angles in other words, or the list is full.`
        : '',
      read.elsewhere
        ? `${read.elsewhere} left out: the ads link to another website.`
        : '',
      read.leftOut
        ? `${read.leftOut} left out: an offer, a holiday or a medical claim.`
        : ''
    ]
      .filter(Boolean)
      .join(' ')
  )
}
