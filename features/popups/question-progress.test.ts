import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildPopup } from './build'
import { compileTemplate } from './compile'
import { parseContent } from './content'
import {
  questionProgressMarkup,
  removeLegacyQuestionDecoration
} from './question-progress'
import { templateReference } from './reference'
import { popupRuntime } from './runtime'
import { askFirstCss, askFirstHtml } from './samples/ask-first'

describe('question progress', () => {
  it.each([1, 2, 3, 4])(
    'starts a %i-question flow with a named, accessible current position',
    (total) => {
      const doc = new DOMParser().parseFromString(
        questionProgressMarkup(total),
        'text/html'
      )
      const label = doc.querySelector('.gros-progress')!
      const progress = doc.querySelector('[role="progressbar"]')!
      expect(label.textContent).toBe(`Question 1 of ${total}`)
      expect(label.getAttribute('aria-live')).toBe('polite')
      expect(label.getAttribute('aria-atomic')).toBe('true')
      expect(progress.getAttribute('aria-label')).toBe('Question progress')
      expect(progress.getAttribute('aria-valuemin')).toBe('1')
      expect(progress.getAttribute('aria-valuemax')).toBe(String(total))
      expect(progress.getAttribute('aria-valuenow')).toBe('1')
      expect(progress.getAttribute('aria-valuetext')).toBe(
        `Question 1 of ${total}`
      )
      expect(progress.hasAttribute('aria-hidden')).toBe(false)
      expect(progress.querySelector('.gros-bar-fill')).not.toBeNull()
      expect(doc.querySelectorAll('[role="progressbar"]')).toHaveLength(1)
    }
  )

  it.each([0, -1, 5, 1.5, Number.NaN, Infinity])(
    'does not create misleading progress for an unsupported question count: %s',
    (total) => {
      expect(questionProgressMarkup(total)).toBe('')
    }
  )
})

describe('the legacy Ask-first decoration', () => {
  it('suppresses the known compiled decoration without changing the template source', () => {
    const source = { html: askFirstHtml, css: askFirstCss }
    const { compiled } = compileTemplate(source)
    const html = compiled.html
    expect(removeLegacyQuestionDecoration(html)).toBe('')
    expect(compiled.html).toBe(html)
    expect(source).toEqual({ html: askFirstHtml, css: askFirstCss })
  })

  it('accepts harmless whitespace in the known complete fragment', () => {
    expect(
      removeLegacyQuestionDecoration(
        `\n ${askFirstHtml.replace(/></g, '>\n  <')} \n`
      )
    ).toBe('')
  })

  it('replaces it only in the branded question flow, retaining the source preview and other layouts', () => {
    const { compiled } = compileTemplate({
      html: askFirstHtml,
      css: askFirstCss
    })
    const questions = [
      { text: 'Who are you shopping for?', options: ['Myself', 'A gift'] }
    ]
    const make = (html: string, withQuestions: boolean) =>
      buildPopup(
        { ...compiled, html },
        parseContent(withQuestions ? { questions } : {}).content,
        { brandName: 'Meadow', mode: 'preview' }
      ).markup
    const asked = make(compiled.html, true)
    expect(asked).not.toContain('class="af-band"')
    expect(asked).toContain('Question 1 of 1')
    expect(make(compiled.html, false)).toContain('class="af-band"')
    const custom = `<section>${compiled.html}<p>Our custom layout</p></section>`
    expect(make(custom, true)).toContain(custom)
    expect(templateReference(askFirstHtml, askFirstCss)).toContain(
      'class="af-band"'
    )
  })

  it.each([
    `<section>${askFirstHtml}</section>`,
    `<h2>Welcome</h2>${askFirstHtml}`,
    `${askFirstHtml}<p>Choose your favourites</p>`,
    askFirstHtml.replace('class="af-band"', 'class="af-band custom"'),
    askFirstHtml.replace('aria-hidden="true"', 'aria-label="Three choices"'),
    askFirstHtml.replace('class="af-dot"', 'class="af-dot selected"'),
    askFirstHtml.replace(
      '<span class="af-dot"></span>',
      '<span class="af-dot">1</span>'
    ),
    askFirstHtml.replace('<span class="af-dot"></span>', ''),
    askFirstHtml.replace('</div>', '<span class="af-dot"></span></div>'),
    askFirstHtml.replace('class="af-band"', 'class="af-band" id="custom"'),
    '<div class="af-band" aria-hidden="true"><img src="https://example.com/photo.jpg"></div>'
  ])('preserves custom layout markup exactly', (html) => {
    expect(removeLegacyQuestionDecoration(html)).toBe(html)
  })
})

describe('question progress in the reviewed runtime', () => {
  afterEach(() => {
    document.querySelectorAll('iframe').forEach((frame) => frame.remove())
    vi.useRealTimers()
  })

  const start = (total: number) => {
    vi.useFakeTimers()
    const frame = document.createElement('iframe')
    document.body.append(frame)
    const win = frame.contentWindow!
    const doc = win.document
    doc.body.innerHTML = `<div class="gros-root" data-mode="live">
<div class="gros-dialog" tabindex="-1">
<section data-gros-section="ask" hidden>
${questionProgressMarkup(total)}
${Array.from(
  { length: total },
  (
    _,
    index
  ) => `<div data-gros-question="${index}" data-gros-text="Question ${index + 1}" hidden>
<button class="gros-option" type="button" aria-pressed="false">First answer</button>
<button class="gros-option" type="button" aria-pressed="false">Second answer</button>
</div>`
).join('')}
<button class="gros-back" type="button" hidden>Back</button>
</section>
<section data-gros-section="signup" hidden><input id="gros-email" type="email"></section>
</div></div>`
    new Function('document', 'window', 'getComputedStyle', popupRuntime)(
      doc,
      win,
      win.getComputedStyle.bind(win)
    )
    return {
      doc,
      root: doc.querySelector('.gros-root')!,
      label: doc.querySelector('.gros-progress')!,
      bar: doc.querySelector<HTMLElement>('.gros-bar')!,
      fill: doc.querySelector<HTMLElement>('.gros-bar-fill')!,
      back: doc.querySelector<HTMLButtonElement>('.gros-back')!,
      answer: (index: number, choice = 0) =>
        doc
          .querySelector(`[data-gros-question="${index}"]`)!
          .querySelectorAll<HTMLButtonElement>('.gros-option')
          [choice]!.click()
    }
  }

  it.each([1, 2, 3, 4])(
    'keeps the current question and accessible progress accurate across %i questions',
    (total) => {
      const flow = start(total)
      expect(flow.root.getAttribute('data-step')).toBe('ask')
      expect(flow.back.hidden).toBe(true)
      for (let index = 0; index < total; index++) {
        expect(flow.label.textContent).toBe(`Question ${index + 1} of ${total}`)
        expect(flow.bar.getAttribute('aria-valuenow')).toBe(String(index + 1))
        expect(flow.bar.getAttribute('aria-valuetext')).toBe(
          `Question ${index + 1} of ${total}`
        )
        expect(flow.fill.style.width).toBe(
          `${Math.round(((index + 1) / total) * 100)}%`
        )
        flow.answer(index)
        expect(flow.bar.getAttribute('aria-valuenow')).toBe(String(index + 1))
        expect(flow.fill.style.width).toBe(
          `${Math.round(((index + 1) / total) * 100)}%`
        )
        vi.advanceTimersByTime(221)
      }
      expect(flow.root.getAttribute('data-step')).toBe('signup')
      expect(flow.bar.getAttribute('aria-valuenow')).toBe(String(total))
    }
  )

  it.each([2, 3, 4])(
    'returns from question 2 in a %i-question flow without losing the previous selection',
    (total) => {
      const flow = start(total)
      flow.answer(0)
      vi.advanceTimersByTime(221)
      expect(flow.back.hidden).toBe(false)
      flow.back.click()
      expect(flow.label.textContent).toBe(`Question 1 of ${total}`)
      expect(flow.bar.getAttribute('aria-valuenow')).toBe('1')
      expect(flow.fill.style.width).toBe(`${Math.round(100 / total)}%`)
      expect(flow.back.hidden).toBe(true)
      const options = flow.doc
        .querySelector('[data-gros-question="0"]')!
        .querySelectorAll('.gros-option')
      expect(options[0]!.getAttribute('aria-pressed')).toBe('true')
      flow.answer(0, 1)
      vi.advanceTimersByTime(221)
      expect(options[0]!.getAttribute('aria-pressed')).toBe('false')
      expect(options[1]!.getAttribute('aria-pressed')).toBe('true')
      expect(flow.label.textContent).toBe(`Question 2 of ${total}`)
      expect(flow.bar.getAttribute('aria-valuenow')).toBe('2')
    }
  )

  it.each([2, 3, 4])(
    'honours Back during the answer transition in a %i-question flow',
    (total) => {
      const flow = start(total)
      flow.answer(0)
      vi.advanceTimersByTime(221)
      flow.answer(1)
      flow.back.click()
      vi.advanceTimersByTime(221)
      expect(flow.root.getAttribute('data-step')).toBe('ask')
      expect(flow.root.getAttribute('data-question')).toBe('0')
      expect(flow.label.textContent).toBe(`Question 1 of ${total}`)
      expect(flow.bar.getAttribute('aria-valuenow')).toBe('1')
      expect(flow.fill.style.width).toBe(`${Math.round(100 / total)}%`)
    }
  )
})
