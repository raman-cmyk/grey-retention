import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildPopup } from './build'
import { compileTemplate, suggestSchema } from './compile'
import { parseContent } from './content'
import { editTarget, focusField } from './edit-map'
import { popupRuntime } from './runtime'
import { nineCardCss, nineCardHtml } from './samples/nine-card'

const template = (() => {
  const source = { html: nineCardHtml, css: nineCardCss }
  const first = compileTemplate(source)
  return compileTemplate({ ...source, schema: suggestSchema(first.compiled) })
    .compiled
})()
const content = parseContent({
  values: { privacyUrl: 'https://shop.example.com/privacy' },
  questions: [{ text: 'Who is it for?', options: ['Me', 'A gift'] }]
}).content
const options = { brandName: 'Field & Co' }

const run = (editable: boolean) => {
  document.body.innerHTML = buildPopup(template, content, {
    ...options,
    mode: 'preview',
    editable
  }).markup
  const post = vi.spyOn(window.parent, 'postMessage').mockReturnValue(undefined)
  new Function(popupRuntime)()
  post.mockClear()
  return (selector: string) => {
    post.mockClear()
    document.querySelector<HTMLElement>(selector)!.click()
    return post.mock.calls
      .map(([m]) => m as unknown as { type: string; slot?: string })
      .filter((m) => m.type === 'edit')
      .map((m) => m.slot)
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('clicking in the editor preview', () => {
  // First: a run of the runtime listens on this page for good.
  it('is only in the editor: never on the store or in another preview', () => {
    expect(run(false)('.gros-logo-wrap')).toEqual([])
    const live = buildPopup(template, content, { ...options, mode: 'live' })
    const asked = buildPopup(template, content, {
      ...options,
      mode: 'live',
      editable: true
    })
    expect(asked).toEqual(live)
    expect(live.markup + live.styles).not.toContain('data-edit')
  })

  it('names the words, the logo and the consent under the pointer', () => {
    const click = run(true)
    expect(click('[data-gros-section="game"] .gros-heading')).toEqual([
      'heading'
    ])
    expect(click('.gros-logo-wrap')).toEqual(['logo'])
    expect(click('.gros-question')).toEqual(['question'])
    expect(click('[data-gros-section="signup"] .gros-heading')).toEqual([
      'signupHeading'
    ])
    expect(click('.gros-consent')).toEqual(['consentText'])
    expect(click('.gros-privacy')).toEqual(['privacyUrl'])
    expect(click('.gros-success-heading')).toEqual(['successHeading'])
  })

  it('leaves buttons, cards, answers and inputs to the shopper', () => {
    const click = run(true)
    for (const part of [
      '[data-gros-card]',
      '.gros-option',
      '#gros-email',
      '.gros-submit',
      '.gros-close'
    ])
      expect(click(part)).toEqual([])
  })
})

describe('where a clicked part is changed', () => {
  it('opens the part of the editor that holds it', () => {
    expect(editTarget('body')).toEqual({ tab: 'words', field: 'body' })
    expect(editTarget('image')).toEqual({ tab: 'look', field: 'image' })
    expect(editTarget('reward')).toEqual({ tab: 'offer', field: 'offer' })
    expect(editTarget('privacyUrl').tab).toBe('rules')
    expect(editTarget('question', 1).field).toBe('questions#1')
  })

  it('goes to the question itself, never to a button that is off', () => {
    document.body.innerHTML = `<div data-popup-field="questions"><ol>
      <li><button disabled>Up</button><button>Down</button><textarea id="q1"></textarea></li>
      <li><button id="q2">Open</button></li></ol></div>
      <div data-popup-field="logo"><a href="/brand">Brand</a><button disabled></button><button id="use"></button></div>`
    const opened = vi.fn()
    document.getElementById('q2')!.addEventListener('click', opened)
    focusField('questions#0')
    expect(document.activeElement?.id).toBe('q1')
    focusField('questions#1')
    expect(opened).toHaveBeenCalledOnce()
    focusField('logo')
    expect(document.activeElement?.id).toBe('use')
    expect(() => focusField('missing')).not.toThrow()
  })
})
