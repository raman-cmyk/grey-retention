// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

const resend = vi.fn()
const createClient = vi.fn()
vi.mock('next/headers', () => ({ cookies: vi.fn() }))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => createClient()
}))
vi.mock('../application/request-context', () => ({
  activeTenantCookieName: 'active_tenant',
  resolveRequestContext: vi.fn()
}))

import { resendConfirmation, signUp } from './actions'

const idle = { status: 'idle' as const }
const form = (email: string) => {
  const data = new FormData()
  data.set('email', email)
  return data
}
const sent = {
  status: 'success',
  message:
    'If that address is waiting to be confirmed, a new email is on its way.'
}

beforeEach(() => {
  resend.mockReset()
  createClient.mockReset()
  createClient.mockResolvedValue({ auth: { resend } })
})

describe('sending the confirmation email again', () => {
  it('asks Supabase for the sign-up email, for the address in lower case', async () => {
    resend.mockResolvedValue({ data: {}, error: null })
    expect(await resendConfirmation(idle, form('Owner@Cedar.Example'))).toEqual(
      sent
    )
    expect(resend).toHaveBeenCalledWith({
      type: 'signup',
      email: 'owner@cedar.example',
      options: {
        emailRedirectTo: expect.stringMatching(/\/auth\/callback\?next=\/home$/)
      }
    })
  })

  it('explains a wrong address next to the field and sends nothing', async () => {
    const result = await resendConfirmation(idle, form('not-an-address'))
    expect(result.status).toBe('error')
    expect(result.fieldErrors?.email?.[0]).toBe('Enter a valid email address.')
    expect(resend).not.toHaveBeenCalled()
  })

  it('gives the same answer for an address Supabase refuses', async () => {
    for (const error of [
      { status: 400, code: 'email_address_invalid' },
      { status: 422, code: 'user_already_exists' },
      { status: 400, code: 'validation_failed' }
    ]) {
      resend.mockResolvedValueOnce({ data: {}, error })
      expect(
        await resendConfirmation(idle, form('owner@cedar.example'))
      ).toEqual(sent)
    }
  })

  it('asks to wait when Supabase’s email limit is reached', async () => {
    for (const error of [
      { status: 429, code: 'over_email_send_rate_limit' },
      { code: 'over_request_rate_limit' }
    ]) {
      resend.mockResolvedValueOnce({ data: {}, error })
      expect(
        await resendConfirmation(idle, form('owner@cedar.example'))
      ).toEqual({
        status: 'error',
        message: 'Too many emails. Wait a few minutes, then try again.'
      })
    }
  })

  it('says plainly when the email could not be sent', async () => {
    for (const error of [
      { status: 500, code: 'unexpected_failure' },
      // Supabase not reached: auth-js answers status 0.
      { status: 0, name: 'AuthRetryableFetchError' },
      {}
    ]) {
      resend.mockResolvedValueOnce({ data: {}, error })
      expect(
        await resendConfirmation(idle, form('owner@cedar.example'))
      ).toEqual({
        status: 'error',
        message: 'We could not send the email. Try again in a few minutes.'
      })
    }
  })

  it('says so when sign-in is not set up here', async () => {
    createClient.mockResolvedValue(null)
    expect(await resendConfirmation(idle, form('owner@cedar.example'))).toEqual(
      {
        status: 'error',
        message: 'Authentication is not configured in this environment.'
      }
    )
  })
})

// AUD-FIX-002: one password rule, and a confirmation link that signs in.
describe('signing up', () => {
  const signupForm = (password: string) => {
    const data = new FormData()
    data.set('name', 'Sam Cedar')
    data.set('email', 'sam@cedar.example')
    data.set('password', password)
    return data
  }

  it('refuses a password shorter than 12 characters', async () => {
    const result = await signUp(idle, signupForm('eight-ch'))
    expect(result.fieldErrors?.password?.[0]).toBe(
      'Use at least 12 characters.'
    )
    expect(createClient).not.toHaveBeenCalled()
  })

  it('sends a confirmation link back through the callback', async () => {
    const signUpCall = vi.fn().mockResolvedValue({ data: {}, error: null })
    createClient.mockResolvedValue({ auth: { signUp: signUpCall } })
    const result = await signUp(idle, signupForm('a-long-password-1'))
    expect(result.status).toBe('success')
    expect(signUpCall.mock.calls[0][0].options.emailRedirectTo).toMatch(
      /\/auth\/callback\?next=\/home$/
    )
  })
})
