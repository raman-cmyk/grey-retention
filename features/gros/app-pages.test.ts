// @vitest-environment node
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { appPages, pageLinks } from './app-pages'
import { answerSchema } from './answer'
import { emptyCheckpoint } from './agent-contract'
import { finalAnswer, grosInstructions } from './agent'

const seen = (
  data: unknown,
  name: 'calendar' | 'klaviyo_read' = 'calendar'
) => [{ data, tool: { name, question: null, id: null } }]
const build = '/plan/email/00000000-0000-4000-8000-000000000101'

describe('the pages Ask GROS can open (GROS-SMART-001)', () => {
  it('names only pages that exist, each one in the instructions', () => {
    for (const { href, label } of appPages) {
      const path = href.replace(/[?#].*$/, '')
      expect(
        existsSync(join(process.cwd(), 'app/(gros)', path, 'page.tsx')),
        href
      ).toBe(true)
      expect(grosInstructions).toContain(`${href} ${label}:`)
    }
    expect(new Set(appPages.map((p) => p.href)).size).toBe(appPages.length)
  })

  it('writes its own words and drops every address it does not know', () => {
    expect(
      pageLinks(
        ['/brand/offers', 'https://evil.example', '//evil.example', '/admin'],
        []
      )
    ).toEqual([{ href: '/brand/offers', label: 'Open Offers' }])
  })

  it('opens a saved item only when a tool returned that address', () => {
    const items = seen({
      items: [{ title: 'Winter sale', open: build }]
    })
    expect(pageLinks([build], items)).toEqual([
      { href: build, label: 'Open Winter sale' }
    ])
    expect(pageLinks([build], [])).toEqual([])
    // Raw data from outside never makes a button, whatever it calls itself.
    expect(
      pageLinks(
        ['/nowhere'],
        seen({ open: '/nowhere', name: 'x' }, 'klaviyo_read')
      )
    ).toEqual([])
    expect(
      pageLinks(
        ['javascript:alert(1)'],
        seen({ title: 'x', open: 'javascript:alert(1)' })
      )
    ).toEqual([])
  })

  it('adds the buttons to the saved answer, and nothing when none is asked', () => {
    const decision = {
      message: 'Add the code under Offers.',
      tools: [],
      followUps: [],
      draft: null
    }
    const answer = finalAnswer(
      { ...decision, open: ['/brand/offers'] },
      emptyCheckpoint()
    )
    expect(answer.blocks).toEqual([
      { type: 'text', text: decision.message },
      {
        type: 'links',
        items: [{ href: '/brand/offers', label: 'Open Offers' }]
      }
    ])
    expect(answerSchema.safeParse(answer).success).toBe(true)
    expect(finalAnswer(decision, emptyCheckpoint()).blocks).toHaveLength(1)
  })

  it('keeps a long answer inside the stored limit with its button', () => {
    const answer = finalAnswer(
      {
        message: '"\n'.repeat(2500),
        tools: [],
        followUps: ['Next'],
        draft: null,
        open: ['/plan']
      },
      emptyCheckpoint()
    )
    expect(JSON.stringify(answer).length).toBeLessThanOrEqual(7900)
  })
})
