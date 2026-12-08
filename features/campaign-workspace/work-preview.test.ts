import { describe, expect, it } from 'vitest'
import { workPreview } from './work-preview'

const proposal = (content: string) => ({
  kind: 'email',
  title: 'Launch note',
  summary: 'A saved campaign.',
  content,
  steps: []
})
describe('actual saved campaign previews', () => {
  it('shows a saved Markdown letter as the email, with its subject outside the body', () => {
    const preview = workPreview(
      proposal(
        '# Subject: A note from us\n# Preview: A little more detail\n\nHello there,\n\n**One useful idea.**\n\n[Read our story](https://example.com/story)\n\n---\nThe team'
      )
    )!
    expect(preview.subject).toBe('A note from us')
    expect(preview.text).toBe(
      'Hello there,\n\nOne useful idea.\n\nRead our story\nhttps://example.com/story\n\nThe team'
    )
    expect(preview.text).not.toMatch(/# Subject|# Preview|\*\*|\]\(/)
  })
  it('shows SMS copy and the proposed day without pretending it is scheduled', () => {
    expect(
      workPreview(
        proposal(
          'Format: SMS\nPlanned date: 2026-12-12\nThe new collection is here.'
        )
      )
    ).toMatchObject({
      channel: 'sms',
      date: '2026-12-12',
      text: 'The new collection is here.',
      html: null
    })
  })
  it('preserves designed HTML but removes active content before crossing to the client', () => {
    const p = workPreview(
      proposal(
        'Format: Designed email\n```html\n<html><body><script>alert(1)</script><h1 onclick="alert(2)">Our collection</h1><iframe src="https://example.com"></iframe></body></html>\n```'
      )
    )!
    expect(p.channel).toBe('email_design')
    expect(p.html).toContain('Our collection')
    expect(p.html).not.toMatch(/<script|onclick=|<iframe/i)
    expect(p.html).toContain('Content-Security-Policy')
  })
  it('reads a real template from exact saved creation arguments', () => {
    const p = workPreview({
      ...proposal('Our saved design.'),
      steps: [
        {
          tool: 'create_email_template',
          label: 'Template draft',
          argumentsJson: JSON.stringify({
            data: { attributes: { html: '<h1>Our brand</h1>' } }
          })
        }
      ]
    })
    expect(p?.html).toContain('Our brand')
  })
  it('does not turn audits, malformed proposals or arbitrary JSON fields into campaigns', () => {
    expect(workPreview({ ...proposal('Report'), kind: 'audit' })).toBeNull()
    expect(workPreview({ content: '<script />' })).toBeNull()
    expect(workPreview(proposal('A plain letter.'))?.channel).toBe('email_text')
  })
})
