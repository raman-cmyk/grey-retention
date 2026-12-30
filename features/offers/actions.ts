'use server'
import { revalidatePath } from 'next/cache'
import { requireRequestContext } from '@/features/auth/application/request-context'
import type { FormResult } from '@/components/ui/action-form'
import { getServerEnvironment } from '@/lib/env/server'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { checkCode } from '@/features/shopify/check'
import { makeStoreCode } from '@/features/shopify/make-code'
import { shopifyMode } from '@/features/shopify/mode'
import { z } from 'zod'
import { discountCap, marginCap } from './cap'
import { parseCode, parseExpiry, parsePercent } from './fields'
import { SupabaseOfferSource } from './source'

const editorsOnly = 'Only the owner or an admin can change offers.'

type Rpc = {
  rpc(
    fn: string,
    args: Record<string, unknown>
  ): PromiseLike<{
    data: unknown
    error: { code?: string; message?: string; details?: string } | null
  }>
}

async function editorSession() {
  const context = await requireRequestContext('client')
  if (!['owner', 'admin'].includes(context.tenantRole))
    return { error: editorsOnly } as const
  const db = await createClient()
  if (!db || getServerEnvironment().AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' } as const
  return { context, db: db as unknown as Rpc, member: db } as const
}

const refresh = () => revalidatePath('/settings')

/** "Save max discount" in Settings. */
export async function saveMaxDiscount(
  _state: FormResult,
  form: FormData
): Promise<FormResult> {
  const session = await editorSession()
  if ('error' in session) return { error: session.error }
  const percent = parsePercent(form.get('percent'), 0)
  const revision = Number(form.get('revision'))
  if (percent === null) return { error: 'Enter a whole number from 0 to 100.' }
  if (!Number.isInteger(revision) || revision < 0)
    return { error: 'Reload the page and try again.' }
  const { error } = await session.db.rpc('set_max_discount', {
    t: session.context.tenantId,
    percent,
    expected_revision: revision
  })
  if (error) {
    if (error.code === 'PT409')
      return {
        error:
          'The biggest discount changed in another window. Reload the page, then try again.'
      }
    if (error.code === '42501') return { error: editorsOnly }
    return {
      error: 'We could not save the biggest discount. Nothing was changed.'
    }
  }
  refresh()
  return {
    message:
      percent === 0
        ? 'Saved. New emails will not offer a discount.'
        : `Saved. New emails offer at most ${percent}% off.`
  }
}

const percentText = z
  .string()
  .trim()
  .regex(/^(\d{1,3})?$/)
const marginForm = z.object({
  margin: percentText,
  floor: percentText,
  revision: z.coerce.number().int().min(0).max(1_000_000_000)
})

/**
 * "Save margin floor" in Settings (owner pick #39): the owner's usual gross
 * margin and the lowest margin they accept on a sale; both empty removes
 * it. Agents then never offer more off than keeps that margin
 * (`discountCap`), whatever the biggest discount allows.
 */
export async function saveMarginFloor(
  _state: FormResult,
  form: FormData
): Promise<FormResult> {
  const session = await editorSession()
  if ('error' in session) return { error: session.error }
  const parsed = marginForm.safeParse({
    margin: form.get('margin') ?? '',
    floor: form.get('floor') ?? '',
    revision: form.get('revision')
  })
  if (!parsed.success)
    return parsed.error.issues.some((i) => i.path[0] === 'revision')
      ? { error: 'Reload the page and try again.' }
      : { error: 'Enter whole percents, like 60 and 30.' }
  const { margin, floor, revision } = parsed.data
  if ((margin === '') !== (floor === ''))
    return {
      error:
        'Enter both percents, or leave both empty to remove the margin floor.'
    }
  const pair =
    margin === '' ? null : { margin: Number(margin), floor: Number(floor) }
  if (pair && (pair.margin < 1 || pair.margin > 99))
    return { error: 'Your usual margin is a whole percent from 1 to 99.' }
  if (pair && pair.floor >= pair.margin)
    return {
      error: `The lowest margin you accept must be below your usual margin of ${pair.margin}%.`
    }
  const { error } = await session.db.rpc('set_margin_floor', {
    t: session.context.tenantId,
    gross_margin: pair?.margin ?? null,
    margin_floor: pair?.floor ?? null,
    expected_revision: revision
  })
  if (error) {
    if (error.code === 'PT409')
      return {
        error:
          error.details === 'no_offer_limits'
            ? 'Save your biggest discount first.'
            : 'Your offers changed in another window. Reload the page, then try again.'
      }
    if (error.code === '23514')
      return {
        error: 'The lowest margin you accept must be below your usual margin.'
      }
    if (error.code === '42501') return { error: editorsOnly }
    return { error: 'We could not save the margin floor. Nothing was changed.' }
  }
  refresh()
  if (!pair)
    return { message: 'Removed. Only your biggest discount limits offers.' }
  const cap = marginCap({
    grossMarginPercent: pair.margin,
    marginFloorPercent: pair.floor
  })
  return {
    message: `Saved. A sale keeps at least ${pair.floor}% margin, so emails offer at most ${cap}% off (or less, if your biggest discount is lower).`
  }
}

/** "Add code" in Settings. */
export async function addDiscountCode(
  _state: FormResult,
  form: FormData
): Promise<FormResult> {
  const session = await editorSession()
  if ('error' in session) return { error: session.error }
  const code = parseCode(form.get('code'))
  const percent = parsePercent(form.get('percent'), 1)
  const expiry = parseExpiry(form.get('expires'), session.context.timezone)
  if (!code)
    return {
      error:
        'Enter the code exactly as it works in your store: 3 to 40 letters, numbers, - or _.'
    }
  if (percent === null) return { error: 'Enter a whole percent from 1 to 100.' }
  if (expiry === undefined) return { error: 'Choose a valid end date.' }
  const refused = await saveCode(session, code, percent, expiry)
  if (refused) return { error: refused }
  const said = await storeSays(session.context.tenantId, code, percent)
  refresh()
  return {
    message: said.problem
      ? `Added ${code}, but emails will not use it yet: ${said.problem}`
      : `Added ${code}. Agents can use it in new emails.${
          said.unchecked
            ? ' Shopify did not answer about it just now. GROS asks again within the hour.'
            : ''
        }`
  }
}

type Editor = Extract<
  Awaited<ReturnType<typeof editorSession>>,
  { context: unknown }
>

/** Puts a code in the brand's list; what is wrong with it, or null. */
async function saveCode(
  session: Editor,
  code: string,
  percent: number,
  expiry: string | null
): Promise<string | null> {
  const { error } = await session.db.rpc('add_discount_code', {
    t: session.context.tenantId,
    code,
    percent,
    expires_at: expiry
  })
  if (!error) return null
  if (error.code === 'PT409')
    return error.details === 'too_many_codes' ? tooMany : inList(code)
  if (error.code === '23514')
    return expiry ? endPassed : 'Check the code and the percent.'
  if (error.code === '42501') return editorsOnly
  return 'We could not add the code. Nothing was changed.'
}
const mostCodes = 200
const tooMany = `You have ${mostCodes} codes. Remove one you no longer use first.`
const inList = (code: string) => `${code} is already in your list.`
const endPassed = 'That end date has passed. Choose a later one.'

/**
 * OFFER-CODES-001: "Make this code" (owner, 30 December 2026: GROS makes
 * discount codes itself). One press of the owner or an admin makes one
 * percent-off code in the connected Shopify store and puts it in the list,
 * never above the most they allow. Everything is checked before the store is
 * asked. Pressing again never makes a second one, so a code that was made
 * but not saved is only saved.
 */
export async function makeDiscountCode(
  _state: FormResult,
  form: FormData
): Promise<FormResult> {
  const session = await editorSession()
  if ('error' in session) return { error: session.error }
  const { tenantId, timezone } = session.context
  const code = parseCode(form.get('code'))
  const percent = parsePercent(form.get('percent'), 1)
  const endsAt = parseExpiry(form.get('expires'), timezone)
  if (!code)
    return { error: 'Name the code with 3 to 40 letters, numbers, - or _.' }
  if (percent === null) return { error: 'Enter a whole percent from 1 to 100.' }
  if (endsAt === undefined) return { error: 'Choose a valid end date.' }
  if (endsAt !== null && Date.parse(endsAt) <= Date.now())
    return { error: endPassed }
  const service = createServiceClient()
  const managed = await new SupabaseOfferSource(session.member).managed(
    tenantId
  )
  if (!managed || !service)
    return {
      error:
        'Your discount rules could not be read. No code was made. Try again.'
    }
  const { maxDiscountPercent: most, limitedBy } = discountCap(managed)
  if (!most)
    return {
      error:
        'You allow no discounts yet. Set your biggest discount in Settings, Campaign rules. No code was made.'
    }
  if (percent > most)
    return {
      error: `The most you allow is ${most}% off${limitedBy === 'margin_floor' ? ', because of the lowest margin you accept' : ''}. Change it in Settings, Campaign rules, or choose a lower percent. No code was made.`
    }
  const same = managed.codes.find(
    (c) => c.code.toUpperCase() === code.toUpperCase()
  )
  // One in the list that the store does not have is made there; any other
  // is his already.
  const missing =
    same?.problem === 'missing' &&
    same.code === code &&
    same.percent === percent &&
    same.expiresAt === endsAt
  if (same && !missing && !same.ended)
    return { error: `${inList(same.code)} Choose another name.` }
  if (!same && managed.codes.length >= mostCodes) return { error: tooMany }
  const problem = await makeStoreCode(service, tenantId, {
    code,
    percent,
    endsAt
  })
  if (problem) return { error: problem }
  const refused = missing
    ? null
    : await saveCode(session, code, percent, endsAt)
  // Two presses at once: the other one saved it.
  if (refused === tooMany)
    return {
      error: `${code} works in your store now, but ${tooMany.charAt(0).toLowerCase()}${tooMany.slice(1)}`
    }
  if (refused && refused !== inList(code))
    return {
      error: `${code} works in your store now, but it is not in your list here yet. Press again to save it: no second code is made.`
    }
  await storeSays(tenantId, code, percent)
  refresh()
  return { message: `${code} works in your store now: ${percent}% off.` }
}

/**
 * With Shopify connected, a new code is checked there at once: what is
 * wrong with it, or that the store could not be asked.
 */
async function storeSays(
  tenantId: string,
  code: string,
  percent: number
): Promise<{ problem?: string; unchecked?: true }> {
  if (shopifyMode() === 'off') return {}
  const db = createServiceClient()
  const said = db ? await checkCode(db, tenantId, code) : 'none'
  if (said === 'none') return {}
  if (said === 'failed') return { unchecked: true }
  if (said.state === 'missing')
    return { problem: 'Shopify has no such code. Create it there first.' }
  if (said.state === 'ended') return { problem: 'it has ended in Shopify.' }
  if (said.state === 'other')
    return { problem: 'in Shopify it is not a plain percent off.' }
  if (said.percent !== null && said.percent !== percent)
    return { problem: `Shopify gives ${said.percent}% off, not ${percent}%.` }
  return said.state === 'scheduled'
    ? { problem: 'it starts later in Shopify.' }
    : {}
}

/**
 * "Remove" next to a code. Emails already in Klaviyo keep their code; an
 * email still being made, or made and not yet in Klaviyo, stops with its
 * reason instead (REL-OFF: it would carry a code that no longer works).
 */
export async function retireDiscountCode(
  _state: FormResult,
  form: FormData
): Promise<FormResult> {
  const session = await editorSession()
  if ('error' in session) return { error: session.error }
  const id = form.get('id')
  if (
    typeof id !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  )
    return { error: 'Reload the page and try again.' }
  const { error } = await session.db.rpc('retire_discount_code', {
    code_id: id
  })
  if (error)
    return {
      error:
        error.code === '42501'
          ? editorsOnly
          : 'We could not remove the code. Nothing was changed.'
    }
  refresh()
  return { message: 'Removed. New emails will not use it.' }
}
