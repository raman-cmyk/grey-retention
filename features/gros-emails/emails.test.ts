import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { adminInvite, mailName, newMessage, notice, teamInvite } from './emails'
import { grosEmails, withSampleWords } from './samples'

const app = 'https://gros.example'
const invite = {
  to: 'ana@example.com',
  store: 'Cedar <b>& Co',
  role: 'Manager',
  link: `${app}/signup?email=ana%40example.com`
}

describe('every email GROS sends (EMAIL-SET-001)', () => {
  it.each(grosEmails.map((e) => [e.key, e] as const))(
    '%s has its picture, a subject, a plain copy and only full links',
    (_, email) => {
      const { subject, html, text } = email.build(app)
      expect(subject.length).toBeGreaterThan(5)
      expect(subject.length).toBeLessThan(80)
      const art = html.match(/email-previews\/img\/(?!mark)([a-z-]+)\.png/)![1]
      expect(existsSync(`public/email-previews/img/${art}.png`)).toBe(true)
      for (const [, url] of html.matchAll(/(?:href|src)="([^"]+)"/g))
        expect(url).toMatch(/^(https:\/\/|\{\{ \.ConfirmationURL \}\}$)/)
      expect(html).not.toMatch(/undefined|<script|\*\*/)
      expect(text).not.toMatch(/undefined|\*\*|<[a-z]/)
      // Gmail cuts an email off past 102 KB.
      expect(html.length).toBeLessThan(40_000)
    }
  )

  it('keeps Supabase’s link in the account emails that need one', () => {
    for (const key of ['confirm', 'reset', 'change-email'])
      expect(grosEmails.find((e) => e.key === key)!.build(app).html).toContain(
        'href="{{ .ConfirmationURL }}"'
      )
    // Nothing of Supabase is left in what people see on the admin page.
    for (const e of grosEmails)
      expect(withSampleWords(e.build(app), app).html).not.toContain('{{')
  })
})

describe('words from people', () => {
  it('are escaped, and the invite carries its link', () => {
    const { html, text } = teamInvite(app, invite)
    expect(html).toContain('Cedar &lt;b&gt;&amp; Co')
    expect(html).toContain(`href="${invite.link}"`)
    expect(text).toContain(invite.link)
    expect(adminInvite(app, invite).html).toContain(`href="${invite.link}"`)
    const message = newMessage(app, {
      from: 'contact',
      who: 'Eve\r\n<i>',
      message: '<img src=x>\nhello'
    })
    expect(message.html).toContain('&lt;img src=x&gt;<br>hello')
    expect(message.html).toContain('Eve &lt;i&gt;')
  })

  it('never let a name add lines or a web address', () => {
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

it('a notice says its own line, opens its page and can be turned off', () => {
  const v = { message: 'Your 15-day plan is ready', path: '/plan', store: 'X' }
  const plan = notice(app, { ...v, kind: 'plan_ready' })
  expect(plan.subject).toBe(v.message)
  expect(plan.html).toContain(`href="${app}/plan"`)
  expect(plan.html).toContain(`href="${app}/notifications"`)
  const stopped = notice(app, { ...v, kind: 'credits', message: 'No credits' })
  expect(stopped.subject).toBe('About your credits')
  expect(stopped.text).toContain('No credits')
})
