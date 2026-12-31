'use server'
import type { Route } from 'next'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { getServerEnvironment } from '@/lib/env/server'
import { logger } from '@/lib/logger'
import { createClient } from '@/lib/supabase/server'
import { publishPayload } from '../build'
import { giving } from '../content'
import {
  approvedCodes,
  readBrandInputs,
  readBrandPopup,
  readPopupTests,
  untyped
} from '../data'
import { asDelivered } from '../optimizer'
import { groupsBeside } from '../offer-pick'
import { greetedAsLive } from '../visitors'
import {
  givenId,
  namesFirstOffer,
  offerSummary,
  problemWords,
  secondContent,
  secondOffers,
  sideLabel,
  startProblem,
  type TestOffer
} from './model'
import { readLivePayload } from './read'

/**
 * POP-OFFER-TEST-001: the owner starts, stops and answers a test of two
 * offers. The browser names only the popup and the second offer; the server
 * reads both again and the database checks them once more.
 */
type Answer = { error?: string }

async function editor() {
  const context = await requireRequestContext('client')
  if (!['owner', 'admin'].includes(context.tenantRole))
    return { error: problemWords.not_allowed }
  const db = await createClient()
  if (!db || getServerEnvironment().AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' }
  return { context, db }
}

const reload = 'Reload the page and try again.'
const ids = z.object({ popupId: z.uuid(), offerId: z.uuid() })

export async function startOfferTest(input: {
  popupId: string
  offerId: string
}): Promise<Answer> {
  const who = await editor()
  if ('error' in who) return who
  const { context, db } = who
  const parsed = ids.safeParse(input)
  if (!parsed.success) return { error: reload }
  const { popupId, offerId } = parsed.data
  const [found, offers, live] = await Promise.all([
    readBrandPopup(db, context.tenantId, popupId),
    approvedCodes(db, context.tenantId),
    readLivePayload(db, context.tenantId, popupId).catch(() => null)
  ])
  if (!found?.version)
    return { error: `This popup could not be read. ${reload}` }
  const { popup, version } = found
  const choices = secondOffers(popup.content.offer, offers)
  const problem = startProblem({
    status: popup.status,
    revision: popup.revision,
    publishedRevision: popup.publishedRevision,
    klaviyoLive: !!popup.klaviyo.formId && popup.klaviyo.state === 'live',
    choices: choices.length,
    canEdit: true
  })
  if (problem) return { error: problemWords[problem] }
  const offer = choices.find((o) => givenId(o) === offerId)
  if (!offer)
    return {
      error: 'That offer can no longer be used. Choose another one.'
    }
  const brand = await readBrandInputs(db, context.tenantId, context, {
    lists: false,
    privacy: false
  })
  const first = asDelivered(popup.content, live)
  const second = secondContent(first, offer)
  const payload = greetedAsLive(
    publishPayload(version.compiled, second, brand.brandName),
    live
  )
  const versions = payload.versions as
    Record<string, { markup: string }> | undefined
  if (
    [
      payload.markup,
      ...Object.values(versions ?? {}).map((v) => v.markup)
    ].some((markup) => namesFirstOffer(first.offer, offer, markup))
  )
    return {
      error: `Your popup still says “${sideLabel(first.offer)}” in words you wrote. Take the discount out of those words, go live, then start the test.`
    }
  const side = (reward: unknown, label: string, showCode: boolean) =>
    ({ reward: reward ?? null, label, showCode }) as TestOffer
  const { error } = await untyped(db).rpc('start_popup_offer_test', {
    t: context.tenantId,
    popup: popupId,
    base_revision: popup.publishedRevision,
    summary: offerSummary(first.offer, offer),
    challenger: {
      markup: payload.markup,
      styles: payload.styles,
      // The test changes the offer alone: when it opens stays as it is live.
      display: live?.display ?? payload.display,
      teaserLabel: payload.teaserLabel,
      primary: payload.primary,
      onPrimary: payload.onPrimary,
      ...(versions ? { versions } : {})
    },
    offers: {
      a: side(
        live?.reward,
        sideLabel(first.offer),
        first.success?.showCode !== false
      ),
      b: side(
        payload.reward,
        sideLabel(offer),
        second.success?.showCode !== false
      )
    }
  })
  if (error) {
    logger.warn('popups.offer_test_refused', { code: error.code })
    return {
      error:
        error.code === 'PT409'
          ? `This popup changed, or a test is already running. ${reload}`
          : 'The test could not start. Your popup is as it was.'
    }
  }
  revalidatePath('/popups', 'layout')
  return {}
}

export async function stopOfferTest(popupId: string): Promise<Answer> {
  const who = await editor()
  if ('error' in who) return who
  if (!z.uuid().safeParse(popupId).success) return { error: reload }
  const { error } = await untyped(who.db).rpc('stop_popup_offer_test', {
    t: who.context.tenantId,
    popup: popupId
  })
  if (error) return { error: 'The test could not be stopped. Try again.' }
  revalidatePath('/popups', 'layout')
  return {}
}

/**
 * "Use 15% off": puts the second offer of a finished test in the popup and
 * opens its check screen. Shoppers see it once he goes live.
 */
export async function takeTestedOffer(input: {
  popupId: string
  testId: string
}): Promise<Answer> {
  const who = await editor()
  if ('error' in who) return who
  const { context, db } = who
  const parsed = z
    .object({ popupId: z.uuid(), testId: z.uuid() })
    .safeParse(input)
  if (!parsed.success) return { error: reload }
  const { popupId, testId } = parsed.data
  const [found, offers, tests] = await Promise.all([
    readBrandPopup(db, context.tenantId, popupId),
    approvedCodes(db, context.tenantId),
    readPopupTests(db, context.tenantId)
  ])
  const reward = tests.get(popupId)?.history.find((h) => h.id === testId)
    ?.offers?.b.reward
  if (!found || !reward) return { error: reload }
  const offer = secondOffers({ mode: 'none' }, offers).find(
    (o) => givenId(o) === (reward.offerId ?? reward.codeId)
  )
  if (!offer)
    return {
      error: 'That offer ended or is above your limit, so it cannot be used.'
    }
  const { popup } = found
  const picked = { ...offer, picked: true as const }
  const { error } = await untyped(db).rpc('save_brand_popup', {
    t: context.tenantId,
    popup: popupId,
    expected: popup.revision,
    name: popup.name,
    content: giving(
      secondContent(popup.content, picked),
      picked,
      groupsBeside(picked, offers)
    ),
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
  redirect(`/popups/${popupId}/ready` as Route)
}
