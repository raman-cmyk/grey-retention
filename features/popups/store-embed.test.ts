import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { embedSnippet, installSteps } from './store-embed'

describe('the store’s one line (POP-AUTO-102)', () => {
  const snippet = embedSnippet(
    'https://app.example.com',
    'gs_0123456789abcdef0123456789abcdef'
  )
  it('names the store, never a popup', () => {
    expect(snippet).toBe(
      '<script async src="https://app.example.com/api/popups/v1/embed" data-gros-store="gs_0123456789abcdef0123456789abcdef"></script>'
    )
  })
  it('gives plain Shopify steps and a message to send to whoever runs the store', () => {
    const { steps, message } = installSteps(snippet, 'shop.example.com')
    expect(steps.join(' ')).toMatch(/theme\.liquid/)
    expect(steps.join(' ')).toMatch(/<\/head>/)
    expect(message).toContain(snippet)
    expect(message).toContain('shop.example.com')
    // Plain words around the line itself.
    expect(message.replace(snippet, '')).not.toMatch(
      /embed|onsite script|form blocks/i
    )
  })
})
