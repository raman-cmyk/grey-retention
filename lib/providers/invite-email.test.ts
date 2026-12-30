import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { inviteMailer, inviteWords, mailName } from './invite-email'

const env = {
  EMAIL_PROVIDER_API_KEY: 're_test',
  EMAIL_FROM: 'GROS <team@cedar.example>'
}
const email = {
  to: 'ana@example.com',
  workspace: 'Cedar <b>& Co',
  role: 'Manager',
  link: 'https://app.example/signup?email=ana%40example.com',
  idempotencyKey: 'invite-1'
}
beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}))
afterEach(() => vi.restoreAllMocks())

describe('inviteMailer', () => {
  it('is off until both a Resend key and a sender are set', () => {
    expect(inviteMailer({})).toBeNull()
    expect(inviteMailer({ ...env, EMAIL_FROM: ' ' })).toBeNull()
    expect(inviteMailer({ ...env, EMAIL_PROVIDER_API_KEY: '' })).toBeNull()
    expect(inviteMailer({ ...env, EMAIL_PROVIDER_API_KEY: 'x' })).toBeNull()
  })

  it('sends one email, with the key that stops doubles', async () => {
    const request = vi.fn(async () => new Response('{}'))
    expect(await inviteMailer(env, request)!.send(email)).toBe(true)
    const [url, init] = request.mock.calls[0] as unknown as [
      string,
      RequestInit
    ]
    expect(url).toBe('https://api.resend.com/emails')
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer re_test',
      'Idempotency-Key': 'invite-1'
    })
    expect(JSON.parse(init.body as string)).toMatchObject({
      from: env.EMAIL_FROM,
      to: ['ana@example.com']
    })
  })

  it('answers false when refused or not reached, and logs no address or key', async () => {
    const refused = async () => new Response('ana@example.com', { status: 403 })
    const down = async () => {
      throw new Error('re_test')
    }
    expect(await inviteMailer(env, refused)!.send(email)).toBe(false)
    expect(await inviteMailer(env, down)!.send(email)).toBe(false)
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls)
    expect(logged).not.toMatch(/ana@|re_test/)
  })
})

describe('the words', () => {
  it('escapes the workspace name and carries the link', () => {
    const words = inviteWords(email)
    expect(words.html).toContain('Cedar &lt;b&gt;&amp; Co')
    expect(words.html).toContain(`href="${email.link}"`)
    expect(words.text).toContain(email.link)
  })

  it('never lets a name add lines or a web address', () => {
    expect(mailName('Cedar\r\nBcc: x')).toBe('Cedar Bcc: x')
    for (const bad of [
      '',
      'Win at https://bad.example',
      'bad.example',
      'www.x'
    ])
      expect(mailName(bad)).toBe('a team')
  })
})
