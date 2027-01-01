'use server'
import type { Route } from 'next'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { getServerEnvironment } from '@/lib/env/server'
import { createClient } from '@/lib/supabase/server'
import { connectKlaviyo } from '@/features/connections/actions'
import { readFooterStyle } from '@/features/brand-footer/data'
import { angleDb } from '@/features/angles/store'
import { untyped } from '@/features/popups/data'
import { maxOffersOfTen } from '@/features/results/chosen-mix'
import { trackDomain } from '@/features/library/inspirations/actions'
import { trackedDomainOf } from '@/features/library/inspirations/domain'
import { hideBrand } from '@/features/inspiration/actions'
import { defaultAssistant } from '@/components/gros/nav'
import { startAdsReading } from './ads/start'
import { correctBrandBook } from './brand-book-corrections'
import { rewriteBrandBookSoon } from './brand-book-writes'
import {
  choicesDb,
  directionSchema,
  letterChoiceSchema,
  type Direction,
  type LetterChoice
} from './choices'
import { startCatalogReading } from './catalog/start'
import { startHistoryReading } from './history/start'
import { setupReadModel } from './flow'
import {
  maxBrandWords,
  maxWebsite,
  stepName,
  websiteOf,
  type ConfirmedStep
} from './flow-model'
import { readStoreSoon } from './read-now'
import { startReviewsReading } from './reviews/start'
import { startSiteReading } from './site/start'
import { copyStyle, copyStyleKeys } from '@/features/copy-styles/styles'

/**
 * The onboarding steps' commands (UI-ONBb). Each checks the owner again on
 * the server; staff only see the steps. A step saved goes back to `/setup`,
 * which opens the step that is Now.
 */
export type SetupAnswer = {
  error?: string
  /** What was done, when the step stays open (a code added). */
  message?: string
  /** An error for one field, by the field's name. */
  fields?: Record<string, string>
}

const ownerOnly = 'Only the workspace owner can set up your store.'
const changedWebsite =
  'Your website was changed in another window. Look at what was found again.'
const setupPath = '/setup' as Route
/** Connect holds several connections: a saved one comes back to it. */
const connectPath = '/setup?step=connect' as Route

async function ownerSession() {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner') return { error: ownerOnly } as const
  const db = await createClient()
  if (!db || getServerEnvironment().AUTH_MODE === 'demo')
    return { error: 'Please sign in again. Nothing was changed.' } as const
  return { context, db } as const
}
type Session = Exclude<
  Awaited<ReturnType<typeof ownerSession>>,
  { error: string }
>

const store = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Enter your store’s name, 2 to 120 letters.')
    .max(120, 'Enter your store’s name, 2 to 120 letters.'),
  website: z
    .string()
    .trim()
    .max(maxWebsite, 'Enter your store’s website, like cedarlane.com.')
})

/** The readers that need only the website: the site, its ads, its reviews. */
async function startReaders({ context, db }: Session) {
  const started = await Promise.all([
    startSiteReading(db, context.tenantId),
    startAdsReading(db, context.tenantId),
    startReviewsReading(db, context.tenantId)
  ])
  return started.every((s) => s.ok)
}

/**
 * Store: the store's name and website, saved with the brand profile's own
 * command (`save_brand`). Everything else in the profile is kept as it is,
 * read on the server, never sent from the page. Then the readers start.
 */
export async function saveStore(
  _state: SetupAnswer,
  form: FormData
): Promise<SetupAnswer> {
  const session = await ownerSession()
  if ('error' in session) return { error: session.error }
  const parsed = store.safeParse({
    name: form.get('name') ?? '',
    website: form.get('website') ?? ''
  })
  const site = parsed.success ? websiteOf(parsed.data.website) : null
  if (!parsed.success || !site) {
    const issues = parsed.success ? [] : parsed.error.issues
    const name = issues.find((i) => i.path[0] === 'name')?.message
    return {
      fields: {
        ...(name ? { name } : {}),
        ...(site
          ? {}
          : { website: 'Enter your store’s website, like cedarlane.com.' })
      }
    }
  }
  const { context, db } = session
  const current = await db
    .from('brand_profiles')
    .select('revision,positioning,voice,prohibitions')
    .eq('tenant_id', context.tenantId)
    .maybeSingle()
  if (current.error)
    return {
      error: 'We could not save your store. Nothing was changed. Try again.'
    }
  const saved = await db.rpc('save_brand', {
    t: context.tenantId,
    expected_revision: current.data?.revision ?? 0,
    brand_name: parsed.data.name,
    domain: site,
    positioning: current.data?.positioning ?? '',
    voice: current.data?.voice ?? '',
    prohibitions: current.data?.prohibitions ?? ''
  })
  if (saved.error)
    return {
      error:
        saved.error.code === '42501'
          ? ownerOnly
          : saved.error.code === 'PT409' || saved.error.code === '40001'
            ? 'Your store was changed in another window. Open setup again.'
            : 'We could not save your store. Nothing was changed. Try again.'
    }
  // A reader that did not start shows on the study page, with Try again.
  await startReaders(session)
  readStoreSoon()
  revalidatePath(setupPath)
  redirect(connectPath)
}

type Db = Session['db']

/** Marks a page the owner looked at (`setup_choices`), with his answer. */
async function confirmed(
  { context, db }: Session,
  step: ConfirmedStep,
  answer?: LetterChoice | Direction
): Promise<SetupAnswer> {
  const saved = await choicesDb(db).rpc('save_setup_choice', {
    t: context.tenantId,
    step,
    ...(answer ? { answer } : {})
  })
  if (!saved.error) return {}
  return {
    error:
      saved.error.code === '42501'
        ? ownerOnly
        : 'We could not save this step. Try again.'
  }
}

/**
 * Look: the owner confirms the look GROS found on the website he was shown
 * (`site`: a change from another window is refused, never confirmed
 * blind). His emails get the simple footer when he chose none.
 */
export async function confirmLook(
  _state: SetupAnswer,
  form: FormData
): Promise<SetupAnswer> {
  const session = await ownerSession()
  if ('error' in session) return { error: session.error }
  const { context, db } = session
  const footer = await readFooterStyle(db, context.tenantId).catch(
    () => undefined
  )
  if (footer === undefined)
    return { error: 'We could not save this step. Try again.' }
  if (footer === null) {
    const chosen = await untyped(db).rpc('set_brand_footer', {
      t: context.tenantId,
      p_style: 'simple'
    })
    if (chosen.error)
      return { error: 'We could not save this step. Try again.' }
  }
  const saved = await db.rpc('save_onboarding_step', {
    t: context.tenantId,
    step: 'brand',
    site_shown: String(form.get('site') ?? '')
  })
  if (saved.error)
    return {
      error:
        saved.error.code === 'PT409'
          ? saved.error.details === 'changed'
            ? changedWebsite
            : 'Save your store’s website first.'
          : saved.error.code === '42501'
            ? ownerOnly
            : 'We could not save this step. Try again.'
    }
  revalidatePath(setupPath)
  redirect(setupPath)
}

const productChoice = z.object({
  product: z.uuid(),
  choice: z.enum(['never', 'sold_out_ok', 'none'])
})

/** Products: never promote one, promote a sold out one, or take it back. */
export async function chooseProduct(
  _state: SetupAnswer,
  form: FormData
): Promise<SetupAnswer> {
  const input = productChoice.safeParse({
    product: form.get('product'),
    choice: form.get('choice')
  })
  if (!input.success) return { error: 'Choose a product first.' }
  const session = await ownerSession()
  if ('error' in session) return { error: session.error }
  const { product, choice } = input.data
  const saved = await choicesDb(session.db).rpc('save_setup_product_choice', {
    t: session.context.tenantId,
    product,
    p_choice: choice === 'none' ? null : choice
  })
  if (saved.error)
    return {
      error:
        saved.error.code === '42501'
          ? ownerOnly
          : 'This was not saved. Try again.'
    }
  revalidatePath(setupPath)
  revalidatePath('/brand')
  return {
    message:
      choice === 'never'
        ? 'Saved. GROS will not promote it.'
        : choice === 'sold_out_ok'
          ? 'Saved. GROS may promote it.'
          : 'Saved.'
  }
}

/** The pages with nothing to fill in: he looked, and it looks right. */
export async function confirmPage(
  _state: SetupAnswer,
  form: FormData
): Promise<SetupAnswer> {
  const step = z
    .enum(['products', 'customers', 'angles'])
    .safeParse(form.get('step'))
  if (!step.success) return { error: 'Open setup again.' }
  const session = await ownerSession()
  if ('error' in session) return { error: session.error }
  if (step.data === 'angles' && form.get('skip') !== '1') {
    const approved = await angleDb(session.db)
      .from('brand_angles')
      .select('id')
      .eq('tenant_id', session.context.tenantId)
      .eq('state', 'approved')
      .limit(1)
    if (approved.error)
      return { error: 'We could not save this step. Try again.' }
    if (!approved.data?.length) return { error: 'Approve at least one first.' }
  }
  const saved = await confirmed(session, step.data)
  if (saved.error) return saved
  revalidatePath(setupPath)
  redirect(setupPath)
}

const customerLine = z.object({
  section: z.enum(['customers.who', 'customers.love', 'customers.worries']),
  action: z.enum(['add', 'replace', 'remove']),
  original: z.string().trim().max(300).nullable(),
  value: z.string().trim().max(300).nullable()
})

/**
 * Customers: the owner corrects one line of what GROS read about them, or
 * adds a group. His words win in the Brand book, which is rewritten after.
 */
export async function correctCustomers(
  _state: SetupAnswer,
  form: FormData
): Promise<SetupAnswer> {
  const input = customerLine.safeParse({
    section: form.get('section'),
    action: form.get('action'),
    original: form.get('original'),
    value: form.get('value')
  })
  if (!input.success) return { error: 'Keep the line to 300 characters.' }
  const { section, action, original, value } = input.data
  if (action !== 'remove' && !value) return { error: 'Write the line first.' }
  if (action !== 'add' && !original) return { error: 'Open setup again.' }
  if (action === 'replace' && original === value)
    return { error: 'Change the words first.' }
  const session = await ownerSession()
  if ('error' in session) return { error: session.error }
  const { context, db } = session
  try {
    await correctBrandBook(db, context.tenantId, {
      section,
      action,
      original: action === 'add' ? null : original,
      value: action === 'remove' ? null : value
    })
  } catch (error) {
    const { code, message = '' } = error as { code?: string; message?: string }
    return {
      error:
        code === '42501'
          ? ownerOnly
          : /already added/i.test(message)
            ? 'You already added this line.'
            : /too many added/i.test(message)
              ? 'You already added 20 lines here. Remove one first.'
              : 'This was not saved. Try again.'
    }
  }
  rewriteBrandBookSoon(context.tenantId)
  revalidatePath(setupPath)
  revalidatePath('/brand')
  return { message: action === 'remove' ? 'Removed.' : 'Saved.' }
}

const brandWords = z
  .string()
  .trim()
  .max(maxBrandWords, `Keep it under ${maxBrandWords} characters.`)

/** Saves how the brand sounds and what to avoid, as a version he approved. */
async function saveVoice(
  db: Db,
  tenantId: string,
  voice: string,
  prohibitions: string
): Promise<SetupAnswer> {
  const current = await db
    .from('brand_profiles')
    .select(
      'revision,approved_revision,brand_name,domain,positioning,voice,prohibitions'
    )
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (current.error || !current.data)
    return { error: 'Save your store’s website first.' }
  const brand = current.data
  const changed = brand.voice !== voice || brand.prohibitions !== prohibitions
  if (!changed && brand.approved_revision === brand.revision) return {}
  const refused = (code: string | undefined) => ({
    error:
      code === 'PT409' || code === '40001'
        ? 'Your brand was changed in another window. Open setup again.'
        : 'We could not save this step. Try again.'
  })
  if (changed) {
    const words = await db.rpc('save_brand', {
      t: tenantId,
      expected_revision: brand.revision,
      brand_name: brand.brand_name,
      domain: brand.domain,
      positioning: brand.positioning,
      voice,
      prohibitions
    })
    if (words.error) return refused(words.error.code)
  }
  // Only an approved version reaches the writers, and this one is his own.
  const approved = await db.rpc('approve_brand', {
    t: tenantId,
    expected_revision: brand.revision + (changed ? 1 : 0)
  })
  if (approved.error) return refused(approved.error.code)
  rewriteBrandBookSoon(tenantId)
  return {}
}

/** Words: how the brand sounds, what to avoid and how text emails read. */
export async function saveWords(
  _state: SetupAnswer,
  form: FormData
): Promise<SetupAnswer> {
  const on = (name: string) => form.get(name) === '1'
  const picked = z.enum([...copyStyleKeys, 'own'])
  const pick = picked.safeParse(form.get('pick'))
  const own = brandWords.safeParse(form.get('voice') ?? '')
  const rules = brandWords.safeParse(form.get('prohibitions') ?? '')
  const letter = letterChoiceSchema.safeParse({
    feel: form.get('feel'),
    signer: form.get('signer'),
    link: form.get('link'),
    logo: on('logo'),
    photo: on('photo'),
    ps: on('ps')
  })
  if (!pick.success) return { error: 'Pick a writing style first.' }
  if (!own.success || !rules.success)
    return { error: `Keep it under ${maxBrandWords} characters.` }
  if (pick.data === 'own' && !own.data)
    return { error: 'Write how you sound first.' }
  if (!letter.success) return { error: 'Open setup again.' }
  const session = await ownerSession()
  if ('error' in session) return { error: session.error }
  const voice = pick.data === 'own' ? own.data : copyStyle(pick.data)!.voice
  const saved = await saveVoice(
    session.db,
    session.context.tenantId,
    voice,
    rules.data
  )
  if (saved.error) return saved
  const step = await confirmed(session, 'words', letter.data)
  if (step.error) return step
  revalidatePath(setupPath)
  redirect(setupPath)
}

/** Growth: the mix of emails, the goal and what to do in a slow month. */
export async function saveDirection(
  _state: SetupAnswer,
  form: FormData
): Promise<SetupAnswer> {
  const emails = (name: string) => Number(form.get(name) ?? NaN)
  const direction = directionSchema.safeParse({
    mix: {
      offer: emails('offer'),
      product: emails('product'),
      education: emails('education'),
      story: emails('story')
    },
    goal: form.get('goal'),
    slow: form.get('slow')
  })
  if (!direction.success) return { error: 'Make your mix ten emails.' }
  if (direction.data.mix.offer > maxOffersOfTen)
    return {
      error: `Keep offers to ${maxOffersOfTen} of every 10 emails, so shoppers still pay full price.`
    }
  const session = await ownerSession()
  if ('error' in session) return { error: session.error }
  const saved = await confirmed(session, 'growth', direction.data)
  if (saved.error) return saved
  revalidatePath(setupPath)
  redirect(setupPath)
}

/**
 * Reads the store again: every reader that failed or never started. The
 * Klaviyo readers (catalog, history) start only once Klaviyo is connected;
 * before that their refusal is no failure.
 */
export async function readStoreAgain(): Promise<SetupAnswer> {
  const session = await ownerSession()
  if ('error' in session) return { error: session.error }
  const { context, db } = session
  const [own, catalog, history] = await Promise.all([
    startReaders(session),
    startCatalogReading(db, context.tenantId),
    startHistoryReading(db, context.tenantId)
  ])
  const klaviyoOk = [catalog, history].every(
    (s) => s.ok || s.code === 'connect_klaviyo'
  )
  if (!own || !klaviyoOk)
    return {
      error: 'We could not start reading your store. Try again in a minute.'
    }
  readStoreSoon()
  revalidatePath(setupPath)
  return {}
}

/**
 * Klaviyo: the key, checked and kept by the Klaviyo card's own action
 * (`connectKlaviyo`: its format in sample mode, with Klaviyo itself once
 * `KLAVIYO_MODE=live`). Then the readers that need Klaviyo start: the
 * catalog and what the store already sent. Its refusal goes under the key.
 */
export async function connectSetupKlaviyo(
  _state: SetupAnswer,
  form: FormData
): Promise<SetupAnswer> {
  const session = await ownerSession()
  if ('error' in session) return { error: session.error }
  const connected = await connectKlaviyo({}, form)
  if (connected.error) return { fields: { apiKey: connected.error } }
  // A reader that does not start now starts the next time Klaviyo is connected.
  await Promise.all([
    startCatalogReading(session.db, session.context.tenantId),
    startHistoryReading(session.db, session.context.tenantId)
  ])
  readStoreSoon()
  revalidatePath(setupPath)
  redirect(connectPath)
}

/** Whether the workspace follows a brand's website now. */
async function follows(session: Session, typed: FormDataEntryValue | null) {
  if (typeof typed !== 'string') return false
  const { context, db } = session
  const capture = await db
    .from('competitor_captures')
    .select('id')
    .eq('domain', trackedDomainOf(typed))
    .maybeSingle()
  if (capture.error || !capture.data) return false
  const followed = await db
    .from('competitor_subscriptions')
    .select('id')
    .eq('tenant_id', context.tenantId)
    .eq('capture_id', capture.data.id)
    .eq('active', true)
    .maybeSingle()
  return !followed.error && !!followed.data
}

/**
 * Rivals: follow a brand, by the Inspiration page's own action. A follow
 * that was saved but could not yet ask for the brand's emails is followed
 * all the same: its words are a note, not a refusal.
 */
async function follow(
  form: FormData
): Promise<SetupAnswer & { saved?: boolean }> {
  const session = await ownerSession()
  if ('error' in session) return { error: session.error }
  const followed = await trackDomain({}, form)
  const saved = !followed.error || (await follows(session, form.get('domain')))
  if (!saved) return { error: followed.error }
  revalidatePath(setupPath)
  // Saved, but its emails were not asked for yet: the brand is already
  // under the brands followed, so say what happens next, not "try again".
  const typed = form.get('domain')
  const domain = typeof typed === 'string' ? trackedDomainOf(typed) : ''
  return {
    message: followed.error
      ? `Following ${domain}. We will try to read its emails again soon.`
      : followed.message,
    saved
  }
}

/** Rivals: a website the owner types; its refusal goes under the field. */
export async function followRival(
  _state: SetupAnswer,
  form: FormData
): Promise<SetupAnswer> {
  const followed = await follow(form)
  return followed.error
    ? { fields: { domain: followed.error } }
    : { message: followed.message }
}

/** Rivals: Follow on a suggested brand's row. */
export async function followSuggestion(
  _state: SetupAnswer,
  form: FormData
): Promise<SetupAnswer> {
  const followed = await follow(form)
  return followed.error
    ? { error: followed.error }
    : { message: followed.message }
}

/**
 * Rivals: Hide on a suggested brand's row (never suggested again), by the
 * Inspiration page's own action and words.
 */
export async function hideRival(
  _state: SetupAnswer,
  form: FormData
): Promise<SetupAnswer> {
  const session = await ownerSession()
  if ('error' in session) return { error: session.error }
  const hidden = await hideBrand({}, form)
  if (hidden.error)
    return {
      // Inspiration's words point to Inspiration; here they point to setup.
      error: hidden.error.startsWith('That brand is no longer suggested')
        ? 'That brand is no longer suggested here. Open setup again.'
        : hidden.error
    }
  revalidatePath(setupPath)
  return { message: `Hidden. ${defaultAssistant} will not suggest it again.` }
}

/** Rivals: the owner skips following a brand for now. */
export async function skipRivals(): Promise<SetupAnswer> {
  const session = await ownerSession()
  if ('error' in session) return { error: session.error }
  const saved = await session.db.rpc('save_onboarding_step', {
    t: session.context.tenantId,
    step: 'rivals'
  })
  if (saved.error) return { error: 'We could not save this step. Try again.' }
  revalidatePath(setupPath)
  redirect(setupPath)
}

/** The step a refused finish names, in the owner's words. */
const unfinished = (key: string | undefined) => {
  const name = stepName(key)
  return name ? `Finish the ${name} step first.` : 'Finish every step first.'
}

/**
 * Finish: only once every step is done, as the screen reads it (Klaviyo
 * with the live-key rule) and as the database checks it again. Then the
 * page that says where to start.
 */
export async function finishSetup(): Promise<SetupAnswer> {
  const session = await ownerSession()
  if ('error' in session) return { error: session.error }
  const view = await setupReadModel(session.context)
  if (!view.flow)
    return { error: 'We could not read your setup. Try again in a minute.' }
  const todo = view.flow.steps.find((s) => !s.done && s.key !== 'check')
  if (todo) return { error: `Finish the ${todo.name} step first.` }
  const saved = await session.db.rpc('save_onboarding_step', {
    t: session.context.tenantId,
    step: 'finish'
  })
  if (saved.error)
    return {
      error:
        saved.error.code === 'PT409'
          ? unfinished(saved.error.details)
          : 'We could not finish setup. Try again.'
    }
  revalidatePath(setupPath)
  redirect('/setup?step=ready' as Route)
}
