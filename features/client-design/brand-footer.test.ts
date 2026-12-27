import { describe, expect, it } from 'vitest'
import { footerProblems } from '@/features/klaviyo-push/html'
import { ownFooterIssues, withGrosFooter } from './brand-footer'

const email = '<html><body><p>Hello</p></body></html>'

describe('the GROS footer on Claude designs', () => {
  it('ends every email with one complete Klaviyo footer', () => {
    const html = withGrosFooter(email)
    expect(footerProblems(html)).toEqual([])
    expect(html).toMatch(/<p>Hello<\/p><!--gros-footer-->[\s\S]*<\/body>/)
    expect(ownFooterIssues(html)).toEqual([])
  })
  it('keeps one footer when a saved draft is revised', () => {
    const html = withGrosFooter(email)
    expect(withGrosFooter(html)).toBe(html)
  })
  it('adds the footer when the body tag is missing', () => {
    expect(footerProblems(withGrosFooter('<p>Hello</p>'))).toEqual([])
  })
  it('asks Claude to remove its own footer, but allows a top web view link', () => {
    const own = email.replace('</body>', "{% unsubscribe 'Leave' %}</body>")
    expect(ownFooterIssues(withGrosFooter(own))).toMatchObject([
      { check: 'footer', found: "{% unsubscribe 'Leave' %}" }
    ])
    expect(ownFooterIssues("{% web_view 'View online' %}<p>Hello</p>")).toEqual(
      []
    )
  })
})
