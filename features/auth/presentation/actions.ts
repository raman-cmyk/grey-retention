'use server'

import { randomUUID } from 'node:crypto'
import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import type { Route } from 'next'
import { z } from 'zod'
import { clientEnvironment } from '@/lib/env/client'
import { emailSoon, emailWelcome } from '@/features/gros-emails/send'
import { logger } from '@/lib/logger'
import { createClient } from '@/lib/supabase/server'
import {
  activeTenantCookieName,
  resolveRequestContext
} from '../application/request-context'
import type {
  AuthActionState,
  AuthSurface,
  WorkspaceActionState
} from '../domain/types'
import { resetCookieName, safeNext } from '../domain/next'

const credentialsSchema = z.object({
  email: z.email('Enter a valid email address.').trim().toLowerCase(),
  password: z.string().min(8, 'Password must contain at least 8 characters.')
})

const emailSchema = z.object({
  email: z.email('Enter a valid email address.').trim().toLowerCase()
})

const signupSchema = credentialsSchema.extend({
  name: z
    .string()
    .trim()
    .min(2, 'Name must contain at least 2 characters.')
    .max(100)
})

const resetSchema = z
  .object({
    password: z.string().min(12, 'Use at least 12 characters.'),
    confirmation: z.string()
  })
  .refine((value) => value.password === value.confirmation, {
    path: ['confirmation'],
    message: 'Passwords do not match.'
  })

const workspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Enter your brand’s name, 2 to 120 letters.')
    .max(120, 'Enter your brand’s name, 2 to 120 letters.'),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      'Use lowercase letters, numbers, and hyphens.'
    ),
  timezone: z.string().trim().min(1).max(100).default('UTC')
})

const landingBySurface: Record<AuthSurface, Route> = {
  client: '/home',
  admin: '/admin/dashboard',
  designer: '/designer/dashboard'
}

type AuthError = { code?: string; status?: number } | null
/** Supabase Auth's own limits (BAS-004): sign-ins, sign-ups and emails. */
const tooMany = (error: AuthError) =>
  error?.status === 429 ||
  error?.code === 'over_email_send_rate_limit' ||
  error?.code === 'over_request_rate_limit'
const tooManyAttempts: AuthActionState = {
  status: 'error',
  message: 'Too many attempts. Wait a few minutes, then try again.'
}
/** Supabase Auth not reached at all (auth-js answers status 0). */
const unreachable = (error: AuthError) => error?.status === 0
const notReached: AuthActionState = {
  status: 'error',
  message: 'We could not reach the sign-in service. Try again in a few minutes.'
}

/**
 * Where an email's link comes back to, so it also signs them in: the address
 * they are on now, because only there is the other half of the link's code
 * kept. Next refuses an action whose origin is not its own host, and
 * Supabase only sends to the addresses it was given.
 */
async function callbackUrl() {
  const origin = (await headers()).get('origin')
  const here = origin && URL.canParse(origin) ? new URL(origin).origin : null
  return `${here && here !== 'null' ? here : clientEnvironment.NEXT_PUBLIC_APP_URL}/auth/callback`
}

function unavailable(): AuthActionState {
  return {
    status: 'error',
    message: 'Authentication is not configured in this environment.'
  }
}

export async function signIn(
  surface: AuthSurface,
  _state: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  const parsed = credentialsSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) {
    return {
      status: 'error',
      fieldErrors: parsed.error.flatten().fieldErrors
    }
  }

  const supabase = await createClient()
  if (!supabase) return unavailable()
  const { error } = await supabase.auth.signInWithPassword(parsed.data)
  if (tooMany(error)) return tooManyAttempts
  if (unreachable(error)) return notReached
  // Supabase says this only when the password was right.
  if (error?.code === 'email_not_confirmed')
    return {
      status: 'error',
      message: 'Confirm your email first. Open the link we sent you.',
      unconfirmed: parsed.data.email
    }
  if (error) {
    return { status: 'error', message: 'Email or password is incorrect.' }
  }
  // ADM-CONSOLE: an open admin invite for this verified email makes the
  // person an admin as they sign in at the admin sign-in. Nothing happens
  // without one; a failure leaves the sign-in as it was.
  if (surface === 'admin')
    await Promise.resolve(supabase.rpc('accept_platform_admin_invite')).catch(
      () => undefined
    )
  const context =
    surface === 'client' ? await resolveRequestContext('client') : null
  if (surface === 'client' && !context) {
    redirect('/onboarding' as Route)
  }
  // Back to the page the session ran out on, when it is a safe one.
  const next = safeNext(surface, formData.get('next'))
  if (next) redirect(next as Route)
  // An owner whose setup is neither finished nor done lands on it (UI-ONBe).
  redirect(
    context?.kind === 'client'
      ? await import('@/features/onboarding/landing').then((m) =>
          m.setupLanding(context)
        )
      : landingBySurface[surface]
  )
}

/**
 * The sign-in form's own action. The surface is a field of the form and not
 * an argument bound to `signIn`: with a bound argument, a form sent before
 * the page's JavaScript had loaded never got an answer.
 */
export async function signInForm(
  state: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  const surface = z
    .enum(['client', 'admin', 'designer'])
    .safeParse(formData.get('surface'))
  return signIn(surface.success ? surface.data : 'client', state, formData)
}

export async function signOut() {
  const supabase = await createClient()
  if (supabase) await supabase.auth.signOut()
  const cookieStore = await cookies()
  cookieStore.delete(activeTenantCookieName)
  redirect('/login')
}

export async function requestPasswordReset(
  _state: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  const parsed = emailSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) {
    return { status: 'error', fieldErrors: parsed.error.flatten().fieldErrors }
  }
  const supabase = await createClient()
  if (!supabase) return unavailable()
  const { error } = await supabase.auth.resetPasswordForEmail(
    parsed.data.email,
    {
      redirectTo: `${await callbackUrl()}?next=/reset-password`
    }
  )
  if (tooMany(error)) return tooManyAttempts
  if (unreachable(error)) return notReached
  if (error)
    return { status: 'error', message: 'Reset request failed. Try again.' }
  const cookieStore = await cookies()
  cookieStore.set(resetCookieName, '1', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/auth/callback',
    maxAge: 60 * 60
  })
  return {
    status: 'success',
    message: 'If the account exists, a reset link is on its way.'
  }
}

/**
 * Why an account was not made, in words the person can act on. What is
 * ours to fix (the email did not go out, sign-ups are off) is logged by its
 * code only, never with the address.
 */
function signUpRefused(error: NonNullable<AuthError>): AuthActionState {
  if (error.code === 'weak_password')
    return {
      status: 'error',
      fieldErrors: {
        password: ['Choose a stronger password: longer, with numbers.']
      }
    }
  if (error.code === 'email_address_invalid')
    return {
      status: 'error',
      fieldErrors: { email: ['This email address does not work. Check it.'] }
    }
  if (error.code === 'user_already_exists' || error.code === 'email_exists')
    return {
      status: 'error',
      message: 'This email already has an account. Log in instead.'
    }
  logger.error('Sign-up refused', {
    code: error.code ?? 'unknown',
    status: error.status ?? 0
  })
  if (error.code === 'signup_disabled')
    return {
      status: 'error',
      message: 'New accounts are closed right now. Write to us on Contact.'
    }
  return {
    status: 'error',
    message:
      'We could not send your confirm email, so no account was made. Try again in a few minutes.'
  }
}

export async function signUp(
  _state: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  const parsed = signupSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) {
    return { status: 'error', fieldErrors: parsed.error.flatten().fieldErrors }
  }
  const supabase = await createClient()
  if (!supabase) return unavailable()
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { full_name: parsed.data.name },
      emailRedirectTo: await callbackUrl()
    }
  })
  if (tooMany(error)) return tooManyAttempts
  if (unreachable(error)) return notReached
  if (error) return signUpRefused(error)
  // Supabase set to ask for no confirmation signs the person in at once.
  if (data.session) redirect('/onboarding' as Route)
  return {
    status: 'success',
    message: 'Open the link we sent you to start.',
    unconfirmed: parsed.data.email
  }
}

/**
 * Sends the sign-up confirmation email again (BAS-001). An address that is
 * unknown, already confirmed or waiting gets the same answer. Only a
 * sign-up still waiting to be confirmed can hit Supabase's email limit or
 * its email server failing (as on Supabase's own public endpoint, which
 * anyone can call with the app's public key); those are said plainly.
 * Supabase's own email limit is the limit; nothing else changes.
 */
export async function resendConfirmation(
  _state: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  const parsed = emailSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) {
    return { status: 'error', fieldErrors: parsed.error.flatten().fieldErrors }
  }
  const supabase = await createClient()
  if (!supabase) return unavailable()
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: parsed.data.email,
    options: { emailRedirectTo: await callbackUrl() }
  })
  if (tooMany(error))
    return {
      status: 'error',
      message: 'Too many emails. Wait a few minutes, then try again.'
    }
  // Supabase not reached (status 0) or failing; an address it refuses
  // gets the same answer as one it sent to.
  if (
    error &&
    (error.status === undefined || error.status === 0 || error.status >= 500)
  )
    return {
      status: 'error',
      message: 'We could not send the email. Try again in a few minutes.'
    }
  return {
    status: 'success',
    message:
      'If that address is waiting to be confirmed, a new email is on its way.'
  }
}

export async function updatePassword(
  _state: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  const parsed = resetSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) {
    return { status: 'error', fieldErrors: parsed.error.flatten().fieldErrors }
  }
  const supabase = await createClient()
  if (!supabase) return unavailable()
  const { error } = await supabase.auth.updateUser({
    password: parsed.data.password
  })
  if (tooMany(error)) return tooManyAttempts
  if (unreachable(error)) return notReached
  if (error)
    return { status: 'error', message: 'Password could not be updated.' }
  return {
    status: 'success',
    message: 'Password updated. You can now sign in.'
  }
}

export async function switchActiveTenant(tenantId: string) {
  const parsed = z.uuid().safeParse(tenantId)
  if (!parsed.success) return { ok: false as const }
  const supabase = await createClient()
  if (!supabase) return { ok: false as const }
  const { data, error } = await supabase.rpc('resolve_client_context', {
    requested_tenant_id: parsed.data
  })
  if (error || !data?.[0]) return { ok: false as const }

  const cookieStore = await cookies()
  cookieStore.set(activeTenantCookieName, parsed.data, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 30
  })
  return { ok: true as const }
}

export async function createWorkspace(
  _state: WorkspaceActionState,
  formData: FormData
): Promise<WorkspaceActionState> {
  const typed = Object.fromEntries(formData)
  // The address GROS suggested, not one the person typed: a brand name that
  // is taken, or has no plain letters in it, never stops a new client.
  const suggested = typed.slugSuggested === '1'
  const parsed = workspaceSchema.safeParse(
    suggested && !typed.slug ? { ...typed, slug: 'store' } : typed
  )
  if (!parsed.success) {
    return { status: 'error', fieldErrors: parsed.error.flatten().fieldErrors }
  }
  const supabase = await createClient()
  if (!supabase) return { status: 'error', message: unavailable().message }
  const create = (slug: string) =>
    supabase.rpc('create_tenant_workspace', {
      workspace_name: parsed.data.name,
      workspace_slug: slug,
      workspace_timezone: parsed.data.timezone
    })
  let { data: tenantId, error } = await create(parsed.data.slug)
  if (suggested && error?.code === '23505')
    ({ data: tenantId, error } = await create(
      `${parsed.data.slug}-${randomUUID().slice(0, 8)}`
    ))
  if (error || !tenantId) {
    return error?.code === '23505'
      ? {
          status: 'error',
          fieldErrors: { slug: ['That address is already taken.'] }
        }
      : { status: 'error', message: 'Workspace could not be created.' }
  }
  const storeId = tenantId
  // EMAIL-SET-001: after the answer, so an email never holds up a new store.
  emailSoon(async () => {
    const { data } = await supabase.auth.getUser()
    if (data.user?.email && data.user.email_confirmed_at)
      await emailWelcome({
        to: data.user.email,
        store: parsed.data.name,
        storeId
      })
  })
  const cookieStore = await cookies()
  cookieStore.set(activeTenantCookieName, tenantId, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 30
  })
  redirect('/setup')
}
