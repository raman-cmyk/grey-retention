'use server'
import type { Route } from 'next'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { getServerEnvironment } from '@/lib/env/server'
import { createClient } from '@/lib/supabase/server'
import { giving } from './content'
import { approvedCodes, readBrandPopup, untyped } from './data'
import { groupsBeside } from './offer-pick'
import { needsDiscount } from './ready'

/**
 * POP-OFFER-202: "Change it to …" beside a live popup that gives something
 * else than the owner chose for new visitors. Saves the popup with that
 * offer and opens its check screen; shoppers see it once he goes live.
 */
export async function giveNewVisitorOffer(
  id: string
): Promise<{ error?: string; message?: string }> {
  const context = await requireRequestContext('client')
  if (!['owner', 'admin'].includes(context.tenantRole))
    return { error: 'Only the owner or an admin can change popups.' }
  const db = await createClient()
  if (!db || getServerEnvironment().AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' }
  if (!z.uuid().safeParse(id).success)
    return { error: 'Reload the page and try again.' }
  const [found, offers] = await Promise.all([
    readBrandPopup(db, context.tenantId, id),
    approvedCodes(db, context.tenantId)
  ])
  if (!found?.version)
    return { error: 'This popup could not be read. Reload the page.' }
  const pick = offers.newVisitor
  if (pick.state !== 'offer' && pick.state !== 'none')
    return { error: 'Choose what new visitors get first.' }
  if (pick.state === 'none' && needsDiscount(found.version.compiled))
    return {
      error:
        'This design is built around an offer. Pick another design, or give new visitors an offer.'
    }
  const offer = pick.state === 'offer' ? pick.offer : { mode: 'none' as const }
  const next = giving(found.popup.content, offer, groupsBeside(offer, offers))
  const { error } = await untyped(db).rpc('save_brand_popup', {
    t: context.tenantId,
    popup: id,
    expected: found.popup.revision,
    name: found.popup.name,
    content: next,
    version: null
  })
  if (error)
    return {
      error:
        error.code === 'PT409'
          ? 'This popup changed since you opened it. Reload the page.'
          : 'Your popup could not be changed. Nothing was saved.'
    }
  revalidatePath('/popups', 'layout')
  redirect(`/popups/${id}/ready` as Route)
}
