import { describe, expect, it, vi } from 'vitest'
import { klaviyoClient } from '@/lib/providers/klaviyo/client'
import { readFlowDefinition } from '@/lib/providers/klaviyo/flow-definitions'
import { emailDesign } from './email-design'
import type { Message } from './sequence'

vi.mock('server-only', () => ({}))

const message: Message = {
  kind: 'message',
  id: '1',
  channel: 'email',
  status: 'live',
  name: null,
  filters: [],
  subject: 'Hi',
  preview: null,
  body: null,
  templateId: 'Tpl',
  messageId: 'Msg',
  testing: false,
  next: null
}
type Answer = { status: number; body: unknown }
const found = (attributes: object, id = 'Tpl'): Answer => ({
  status: 200,
  body: { data: { type: 'template', id, attributes } }
})
const refused = (status: number): Answer => ({ status, body: { errors: [] } })
const byTemplate = '/api/templates/Tpl'
const byMessage = '/api/flow-messages/Msg/template'

/** Klaviyo giving each address its answers in turn, the last one again. */
function klaviyo(answers: Record<string, Answer[]>) {
  const asked: string[] = []
  const client = klaviyoClient(`pk_${'0'.repeat(34)}`, {
    transport: async ({ url }) => {
      const path = new URL(url).pathname
      const nth = asked.filter((p) => p === path).length
      asked.push(path)
      const given = answers[path] ?? [refused(404)]
      const answer = given[Math.min(nth, given.length - 1)]!
      return {
        status: answer.status,
        headers: {},
        body: JSON.stringify(answer.body)
      }
    }
  })
  return { client, asked }
}
const open = (client: ReturnType<typeof klaviyo>['client'], m = message) =>
  emailDesign(client, m, async () => {})

describe('an email’s design', () => {
  it('comes without scripts or links that work', async () => {
    const { client, asked } = klaviyo({
      [byTemplate]: [
        found({
          html: '<p onclick="x()">Hello</p><script>steal()</script><a href="https://x.example">Go</a>'
        })
      ]
    })
    const design = await open(client)
    const html = 'html' in design ? design.html : ''
    expect(html).toContain('Hello')
    expect(html).not.toMatch(/<script|onclick|steal\(\)/)
    expect(asked).toEqual([byTemplate])
  })

  it('is asked for again when Klaviyo fails for a moment', async () => {
    const { client, asked } = klaviyo({
      [byTemplate]: [refused(503), found({ html: '<p>Hello</p>' })]
    })
    expect(await open(client)).toMatchObject({ cut: false })
    expect(asked).toEqual([byTemplate, byTemplate])
  })

  it('comes from the message when its template is gone, unknown or refused', async () => {
    const now = { [byMessage]: [found({ html: '<p>New</p>' }, 'Other')] }
    const cases: [Record<string, Answer[]>, Message][] = [
      [now, message],
      [now, { ...message, templateId: null }],
      [{ ...now, [byTemplate]: [refused(400)] }, message],
      [{ ...now, [byTemplate]: [refused(500)] }, message]
    ]
    for (const [answers, m] of cases) {
      const design = await open(klaviyo(answers).client, m)
      expect('html' in design && design.html).toContain('New')
    }
  })

  it('says why there is none', async () => {
    const say = async (answer: Answer) =>
      open(klaviyo({ [byTemplate]: [answer], [byMessage]: [answer] }).client)
    expect(await say(found({ html: '', text: 'Hi' }))).toEqual({
      missing: 'This email is plain text, so it has no design.'
    })
    expect(await say(found({ html: '' }))).toEqual({
      missing: 'This email is still empty in Klaviyo.'
    })
    expect(await say(refused(404))).toEqual({
      missing: 'This email has no design in Klaviyo yet.'
    })
    expect(await say(refused(403))).toEqual({
      missing: expect.stringContaining('read access to Templates')
    })
    expect(await say(refused(401))).toEqual({
      missing: expect.stringContaining('Reconnect')
    })
    expect(await say(refused(503))).toEqual({
      missing: 'Klaviyo did not answer just now.',
      retry: true
    })
    // Klaviyo did answer: asking again would not help.
    expect(await say(refused(400))).toEqual({
      missing: expect.stringContaining('Open the email in Klaviyo')
    })
    expect(
      await open(
        klaviyo({ [byMessage]: [{ status: 200, body: { data: null } }] }).client
      )
    ).toEqual({ missing: 'This email has no design in Klaviyo yet.' })
  })

  it('stops waiting when Klaviyo never answers', async () => {
    vi.useFakeTimers()
    try {
      const silent = klaviyoClient(`pk_${'0'.repeat(34)}`, {
        transport: () => new Promise(() => {})
      })
      const design = emailDesign(silent, message)
      await vi.advanceTimersByTimeAsync(25_000)
      expect(await design).toMatchObject({ retry: true })
    } finally {
      vi.useRealTimers()
    }
  })

  it('finds the message in a flow as Klaviyo gives it, also in a test', async () => {
    const send = {
      id: '1',
      type: 'send-email',
      data: {
        status: 'draft',
        message: { subject_line: 'Hi', template_id: 'Tpl', id: 'Msg' }
      },
      links: { next: null }
    }
    const test = {
      id: '1',
      type: 'ab-test',
      data: { status: 'draft', main_action: { ...send, id: '9' } },
      links: { next: null }
    }
    for (const action of [send, test]) {
      const { client } = klaviyo({
        '/api/flows/Flow': [
          {
            status: 200,
            body: {
              data: {
                type: 'flow',
                id: 'Flow',
                attributes: {
                  name: 'Welcome',
                  status: 'live',
                  archived: false,
                  definition: {
                    triggers: [{ type: 'list', id: 'L' }],
                    profile_filter: null,
                    entry_action_id: '1',
                    actions: [action]
                  }
                }
              }
            }
          }
        ],
        [byMessage]: [found({ html: '<p>New</p>' }, 'Other')]
      })
      const flow = await readFlowDefinition(client, 'Flow')
      const design = await open(client, flow.actions.get('1') as Message)
      expect('html' in design && design.html).toContain('New')
    }
  })
})
