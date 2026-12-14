import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildPopup, publishBlockers, publishPayload } from './build'
import { compileTemplate, suggestSchema } from './compile'
import { parseContent } from './content'
import { frameSandbox, popupDocument, runtimeHash } from './render'
import { popupRuntime } from './runtime'
import { nineCardCss, nineCardHtml } from './samples/nine-card'

const template = (() => {
  const first = compileTemplate({ html: nineCardHtml, css: nineCardCss })
  return compileTemplate({
    html: nineCardHtml,
    css: nineCardCss,
    schema: suggestSchema(first.compiled)
  }).compiled
})()

const content = (extra: Record<string, unknown> = {}) =>
  parseContent({
    values: {
      heading: 'Pick 3 cards',
      privacyUrl: 'https://shop.example.com/privacy'
    },
    offer: {
      mode: 'code',
      codeId: '00000000-0000-4000-8000-00000000c010',
      code: 'WELCOME10',
      percent: 10
    },
    list: { id: 'LIST1', name: 'Newsletter', optIn: 'double' },
    origins: ['https://shop.example.com'],
    // The owner chose "Shown on screen" (unset means sent by email).
    success: { showCode: true },
    ...extra
  }).content

describe('the frame document', () => {
  it('pins the reviewed runtime by its SHA-256', () => {
    const hash = createHash('sha256')
      .update(popupRuntime, 'utf8')
      .digest('base64')
    expect(runtimeHash).toBe(`sha256-${hash}`)
  })

  it('allows only the runtime to run, and nothing to leave the frame', () => {
    const doc = buildPopup(template, content(), {
      brandName: 'Field & Co',
      mode: 'live'
    }).document
    const csp = doc.match(
      /http-equiv="Content-Security-Policy" content="([^"]+)"/
    )![1]!
    expect(csp).toContain("default-src 'none'")
    expect(csp).toContain(`script-src '${runtimeHash}'`)
    expect(csp).toContain("form-action 'none'")
    expect(csp).toContain("connect-src 'none'")
    expect(csp).toContain("base-uri 'none'")
    expect(csp).not.toContain('unsafe-eval')
    expect(doc.match(/<script/g)).toHaveLength(1)
    expect(frameSandbox).toBe('allow-scripts')
  })

  it('escapes brand words so they can never become markup', () => {
    const doc = buildPopup(
      template,
      content({
        values: {
          heading: '<img src=x onerror=alert(1)>',
          privacyUrl: 'https://shop.example.com/privacy'
        }
      }),
      { brandName: '"><script>alert(1)</script>', mode: 'live' }
    ).document
    expect(doc).not.toContain('<img src=x')
    expect(doc).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(doc.match(/<script/g)).toHaveLength(1)
    const parsed = new DOMParser().parseFromString(
      popupDocument('<p>x</p>', '</style><script>x()</script>'),
      'text/html'
    )
    expect(parsed.querySelectorAll('script')).toHaveLength(1)
  })

  it('shows one consistent offer: the code’s own percent on every card', () => {
    const { markup } = buildPopup(template, content(), {
      brandName: 'Field & Co',
      mode: 'live'
    })
    expect(markup.match(/mc-pct">10%</g)).toHaveLength(9)
    expect(markup).toContain('data-reward="Your reward: 10% off"')
    expect(markup).not.toContain('WELCOME10')
  })

  it('removes the selectable success code while retaining the approved offer for validation', () => {
    const hidden = content({ success: { showCode: false } })
    const { markup } = buildPopup(template, hidden, {
      brandName: 'Field & Co',
      mode: 'live'
    })
    expect(markup).toContain('data-show-code="off"')
    expect(markup).not.toContain('class="gros-code"')
    expect(markup).not.toContain('WELCOME10')
    const payload = publishPayload(template, hidden, 'Field & Co')
    expect(payload.success).toEqual({ showCode: false })
    expect(payload.reward?.code).toBe('WELCOME10')
    expect(payload.claimsDiscount).toBe(true)
    expect(publishBlockers(template, hidden, new Set())).toContainEqual(
      expect.objectContaining({ field: 'offer' })
    )
  })

  it('shows a clear placeholder, never a made-up discount, when no offer is approved', () => {
    const { markup, note } = buildPopup(
      template,
      content({ offer: { mode: 'none' } }),
      { brandName: 'Field & Co', mode: 'preview' }
    )
    expect(markup).not.toMatch(/\d+%/)
    expect(markup).toContain('mc-pct">Offer<')
    // The preview label sits beside the popup, never inside its design.
    expect(note).toContain('no approved offer yet')
    expect(markup).not.toContain('Preview:')
  })
})

describe('the reviewed runtime (in a test page)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('never reveals a hidden code from a signup result, even with a legacy code node', () => {
    vi.useFakeTimers()
    document.body.innerHTML = buildPopup(
      template,
      content({ success: { showCode: false } }),
      { brandName: 'Field & Co', mode: 'live' }
    ).markup
    document
      .querySelector('[data-gros-section="success"]')!
      .insertAdjacentHTML(
        'beforeend',
        '<div class="gros-code"><p class="gros-code-text">STALE</p></div>'
      )
    new Function(popupRuntime)()
    document
      .querySelectorAll<HTMLElement>('[data-gros-card]')
      .forEach((card, index) => {
        if (index < 3) card.click()
      })
    document.querySelector<HTMLButtonElement>('.gros-next')!.click()
    document.querySelector<HTMLInputElement>('#gros-email')!.value =
      'ana@example.com'
    document.querySelector<HTMLButtonElement>('.gros-submit')!.click()
    window.dispatchEvent(
      new MessageEvent('message', {
        source: window,
        data: {
          gros: 'popup',
          v: 1,
          type: 'result',
          ok: true,
          state: 'received',
          code: 'WELCOME10',
          doubleOptIn: false
        }
      })
    )
    expect(
      document.querySelector<HTMLElement>('.gros-root')!.dataset.step
    ).toBe('success')
    expect(document.querySelector('.gros-code-text')!.textContent).toBe('')
    expect(document.querySelector<HTMLElement>('.gros-code')!.hidden).toBe(true)
    expect(document.querySelector<HTMLElement>('.gros-confirm')!.hidden).toBe(
      true
    )
  })

  it('plays the game once per card, then signs up and shows the code', () => {
    vi.useFakeTimers()
    const sent: { type: string; [k: string]: unknown }[] = []
    vi.spyOn(window, 'postMessage').mockImplementation((m: unknown) => {
      sent.push(m as { type: string })
    })
    document.body.innerHTML = buildPopup(template, content(), {
      brandName: 'Field & Co',
      mode: 'live'
    }).markup
    new Function(popupRuntime)()
    const root = document.querySelector<HTMLElement>('.gros-root')!
    const cards = [
      ...document.querySelectorAll<HTMLElement>('[data-gros-card]')
    ]
    const next = document.querySelector<HTMLButtonElement>('.gros-next')!
    expect(sent[0]).toMatchObject({
      gros: 'popup',
      v: 1,
      type: 'step',
      step: 'game'
    })
    expect(sent.at(-1)).toMatchObject({ type: 'ready' })
    expect(cards).toHaveLength(9)
    expect(cards[0]!.getAttribute('role')).toBe('button')
    expect(next.disabled).toBe(true)

    // The same card twice counts once.
    cards[4]!.click()
    cards[4]!.click()
    expect(root.dataset.picked).toBe('1')
    expect(next.disabled).toBe(true)

    // Keyboard picks work too.
    cards[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    cards[8]!.click()
    expect(root.dataset.picked).toBe('3')
    expect(root.classList.contains('gros-revealed')).toBe(true)
    expect(document.querySelectorAll('.mc-t.gros-on')).toHaveLength(3)
    // Each pick marks the card's own n-th target (the cumulative hash state).
    expect(
      cards[4]!.querySelector('.mc-s1')!.classList.contains('gros-on')
    ).toBe(true)
    expect(
      cards[0]!.querySelector('.mc-s2')!.classList.contains('gros-on')
    ).toBe(true)
    expect(
      cards[8]!.querySelector('.mc-s3')!.classList.contains('gros-on')
    ).toBe(true)

    // A fourth pick does nothing.
    cards[2]!.click()
    expect(root.dataset.picked).toBe('3')
    expect(next.disabled).toBe(false)

    next.click()
    expect(root.dataset.step).toBe('signup')

    // A bad email stays on the form.
    const email = document.querySelector<HTMLInputElement>('#gros-email')!
    const submit = document.querySelector<HTMLButtonElement>('.gros-submit')!
    email.value = 'not-an-email'
    submit.click()
    expect(email.getAttribute('aria-invalid')).toBe('true')
    expect(sent.some((m) => m.type === 'submit')).toBe(false)

    email.value = 'ana@example.com'
    submit.click()
    expect(submit.disabled).toBe(true)
    expect(submit.textContent).toBe('Sending…')
    expect(sent.at(-1)).toMatchObject({
      type: 'submit',
      email: 'ana@example.com',
      phone: null,
      smsConsent: false
    })

    // Messages from anywhere but the page that holds the frame are ignored.
    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          gros: 'popup',
          v: 1,
          type: 'result',
          ok: true,
          state: 'received',
          code: 'EVIL'
        },
        source: null
      })
    )
    expect(root.dataset.step).toBe('signup')

    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          gros: 'popup',
          v: 1,
          type: 'result',
          ok: true,
          state: 'received',
          code: 'WELCOME10',
          doubleOptIn: false
        },
        source: window
      })
    )
    expect(root.dataset.step).toBe('success')
    expect(document.querySelector('.gros-code-text')!.textContent).toBe(
      'WELCOME10'
    )
    expect(document.querySelector<HTMLElement>('.gros-confirm')!.hidden).toBe(
      true
    )

    document.querySelector<HTMLButtonElement>('.gros-dismiss')!.click()
    expect(sent.at(-1)).toMatchObject({ type: 'close', reason: 'done' })
  })
})

describe('reveal announcements', () => {
  afterEach(() => {
    document.querySelectorAll('iframe').forEach((frame) => frame.remove())
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  const start = (
    extra: Record<string, unknown> = {},
    mode: 'live' | 'preview' = 'live'
  ) => {
    vi.useFakeTimers()
    const frame = document.createElement('iframe')
    document.body.append(frame)
    const win = frame.contentWindow!
    const doc = win.document
    doc.body.innerHTML = buildPopup(template, content(extra), {
      brandName: 'Field & Co',
      mode
    }).markup
    new Function('document', 'window', 'getComputedStyle', popupRuntime)(
      doc,
      win,
      win.getComputedStyle.bind(win)
    )
    return {
      doc,
      win,
      root: doc.querySelector<HTMLElement>('.gros-root')!,
      dialog: doc.querySelector<HTMLElement>('.gros-dialog')!,
      live: doc.querySelector<HTMLElement>('.gros-live')!,
      cards: [...doc.querySelectorAll<HTMLElement>('[data-gros-card]')],
      next: doc.querySelector<HTMLButtonElement>('.gros-next')!
    }
  }

  it('announces the approved reward once after the final card', () => {
    const flow = start()
    flow.cards.slice(0, 3).forEach((card) => card.click())
    vi.advanceTimersByTime(30)
    expect(flow.live.getAttribute('aria-live')).toBe('polite')
    expect(flow.live.textContent).toBe(
      'All 3 cards turned over. Your reward: 10% off.'
    )
    expect(flow.cards[0]!.getAttribute('aria-label')).toBe(
      'Card 1 of 9, turned over: Your reward: 10% off'
    )
  })

  it('does not announce a reward when no offer is approved', () => {
    const flow = start({ offer: { mode: 'none' } })
    flow.cards.slice(0, 3).forEach((card) => card.click())
    vi.advanceTimersByTime(30)
    expect(flow.live.textContent).toBe('All 3 cards turned over.')
    expect(flow.cards[0]!.getAttribute('aria-label')).toBe(
      'Card 1 of 9, turned over'
    )
  })

  it('repeats useful game feedback after another selection', () => {
    const flow = start()
    flow.cards[0]!.click()
    vi.advanceTimersByTime(30)
    expect(flow.live.textContent).toBe(
      'Card 1 turned over: Your reward: 10% off. Pick 2 more.'
    )
    flow.cards[0]!.click()
    expect(flow.live.textContent).toBe('')
    vi.advanceTimersByTime(30)
    expect(flow.live.textContent).toBe(
      'Card 1 is already turned over. Pick another card.'
    )
  })

  it.each([false, true])(
    'clears game feedback and delayed focus when continuing (questions: %s)',
    (withQuestions) => {
      const flow = start(
        withQuestions
          ? {
              questions: [{ text: 'Shopping for?', options: ['Me', 'A gift'] }]
            }
          : {}
      )
      flow.cards.slice(0, 3).forEach((card) => card.click())
      vi.advanceTimersByTime(30)
      expect(flow.live.textContent).not.toBe('')
      const focusDialog = vi.spyOn(flow.dialog, 'focus')
      flow.next.click()
      expect(flow.root.dataset.step).toBe(withQuestions ? 'ask' : 'signup')
      expect(flow.live.textContent).toBe('')
      focusDialog.mockClear()
      vi.advanceTimersByTime(1100)
      expect(flow.live.textContent).toBe('')
      expect(focusDialog).not.toHaveBeenCalled()
    }
  )

  it.each(['ask', 'signup', 'success'])(
    'cancels a pending game announcement when preview navigation opens %s',
    (step) => {
      const flow = start(
        { questions: [{ text: 'Shopping for?', options: ['Me', 'A gift'] }] },
        'preview'
      )
      flow.cards[0]!.click()
      flow.win.dispatchEvent(
        new MessageEvent('message', {
          source: flow.win.parent,
          data: { gros: 'popup', v: 1, type: 'preview_step', step }
        })
      )
      expect(flow.root.dataset.step).toBe(step)
      vi.advanceTimersByTime(1100)
      expect(flow.live.textContent).toBe('')
    }
  )

  it('keeps the live region empty through signup and a successful submission', () => {
    const flow = start()
    flow.cards.slice(0, 3).forEach((card) => card.click())
    flow.next.click()
    const email = flow.doc.querySelector<HTMLInputElement>('#gros-email')!
    email.value = 'ana@example.com'
    flow.doc.querySelector<HTMLButtonElement>('.gros-submit')!.click()
    flow.win.dispatchEvent(
      new MessageEvent('message', {
        source: flow.win.parent,
        data: {
          gros: 'popup',
          v: 1,
          type: 'result',
          ok: true,
          state: 'received',
          code: 'WELCOME10',
          doubleOptIn: false
        }
      })
    )
    expect(flow.root.dataset.step).toBe('success')
    vi.advanceTimersByTime(1100)
    expect(flow.live.textContent).toBe('')
    expect(flow.doc.querySelector('.gros-code-text')!.textContent).toBe(
      'WELCOME10'
    )
  })
})

describe('the questions step', () => {
  const asked = content({
    questions: [
      { text: 'Who are you shopping for?', options: ['Myself', 'A gift'] },
      { text: 'How did you find us?', options: ['Search', 'A friend'] }
    ]
  })

  it('renders one block per question with its options, between the game and the sign-up', () => {
    const { markup } = buildPopup(template, asked, {
      brandName: 'Test',
      mode: 'preview'
    })
    const game = markup.indexOf('data-gros-section="game"')
    const ask = markup.indexOf('data-gros-section="ask"')
    const signup = markup.indexOf('data-gros-section="signup"')
    expect(game).toBeGreaterThan(-1)
    expect(ask).toBeGreaterThan(game)
    expect(signup).toBeGreaterThan(ask)
    expect(markup.match(/data-gros-question="\d"/g)).toHaveLength(2)
    expect(markup.match(/class="gros-option"/g)).toHaveLength(4)
    expect(markup).toContain('data-gros-text="Who are you shopping for?"')
    expect(markup).toContain('class="gros-progress"')
    expect(markup).toContain('class="gros-back"')
  })

  it('escapes the owner’s words and renders nothing when there are no questions', () => {
    const hostile = content({
      questions: [
        { text: '<img src=x onerror=alert(1)>', options: ['"a"', "<b>'b'</b>"] }
      ]
    })
    const { markup } = buildPopup(template, hostile, {
      brandName: 'Test',
      mode: 'preview'
    })
    expect(markup).not.toContain('<img src=x')
    expect(markup).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(markup).not.toContain('<b>')
    const plain = buildPopup(template, content(), {
      brandName: 'Test',
      mode: 'preview'
    })
    expect(plain.markup).not.toContain('data-gros-section="ask"')
  })

  it('drives them in the runtime and sends the answers with the sign-up', () => {
    expect(popupRuntime).toContain('data-gros-section="ask"')
    expect(popupRuntime).toContain('answers: answers.filter(Boolean)')
    expect(popupRuntime).toContain("'Question ' + (i + 1) + ' of ' + qs.length")
  })
})

describe('editor-only step navigation', () => {
  it('does not reveal a hidden code through a preview message', () => {
    document.body.innerHTML = buildPopup(
      template,
      content({ success: { showCode: false } }),
      { brandName: 'Meadow', mode: 'preview' }
    ).markup
    document
      .querySelector('[data-gros-section="success"]')!
      .insertAdjacentHTML(
        'beforeend',
        '<div class="gros-code"><p class="gros-code-text">STALE</p></div>'
      )
    new Function(popupRuntime)()
    window.dispatchEvent(
      new MessageEvent('message', {
        source: window,
        data: {
          gros: 'popup',
          v: 1,
          type: 'preview_step',
          step: 'success',
          code: 'WELCOME10'
        }
      })
    )
    expect(
      document.querySelector<HTMLElement>('.gros-root')!.dataset.step
    ).toBe('success')
    expect(document.querySelector('.gros-code-text')!.textContent).toBe('')
    expect(document.querySelector<HTMLElement>('.gros-code')!.hidden).toBe(true)
  })

  it.each(['live', 'preview'] as const)(
    'restricts step overrides in %s documents',
    (mode) => {
      document.body.innerHTML = buildPopup(template, content(), {
        brandName: 'Meadow',
        mode
      }).markup
      new Function(popupRuntime)()
      window.dispatchEvent(
        new MessageEvent('message', {
          source: window,
          data: {
            gros: 'popup',
            v: 1,
            type: 'preview_step',
            step: 'success',
            code: 'WELCOME10'
          }
        })
      )
      expect(
        document.querySelector('.gros-root')?.getAttribute('data-step')
      ).toBe(mode === 'preview' ? 'success' : 'game')
      if (mode === 'preview')
        expect(document.querySelector('.gros-code-text')?.textContent).toBe(
          'WELCOME10'
        )
    }
  )
})

describe('preview readiness recovery', () => {
  afterEach(() => {
    document.querySelectorAll('iframe').forEach((frame) => frame.remove())
    vi.restoreAllMocks()
  })

  const request = { gros: 'popup', v: 1, type: 'preview_ready' }
  const start = (mode: 'live' | 'preview') => {
    const frame = document.createElement('iframe')
    document.body.append(frame)
    const win = frame.contentWindow!
    const doc = win.document
    const sent: unknown[] = []
    vi.spyOn(win.parent, 'postMessage').mockImplementation(
      (message: unknown) => {
        sent.push(message)
      }
    )
    doc.body.innerHTML = buildPopup(template, content(), {
      brandName: 'Meadow',
      mode
    }).markup
    new Function('document', 'window', 'getComputedStyle', popupRuntime)(
      doc,
      win,
      win.getComputedStyle.bind(win)
    )
    return {
      win,
      root: doc.querySelector<HTMLElement>('.gros-root')!,
      sent,
      receive: (data: unknown, source: Window | null = win.parent) =>
        win.dispatchEvent(new MessageEvent('message', { data, source }))
    }
  }

  it.each(['preview', 'live'] as const)(
    'keeps startup ready and restricts readiness recovery in %s mode',
    (mode) => {
      const flow = start(mode)
      expect(flow.sent.at(-1)).toEqual({
        gros: 'popup',
        v: 1,
        type: 'ready'
      })
      flow.sent.length = 0
      flow.receive(request)
      expect(flow.sent).toEqual(
        mode === 'preview' ? [{ gros: 'popup', v: 1, type: 'ready' }] : []
      )
      expect(flow.root.dataset.step).toBe('game')
    }
  )

  it('recovers a missed startup notification without resetting the selected preview step', () => {
    const flow = start('preview')
    flow.receive({ gros: 'popup', v: 1, type: 'preview_step', step: 'signup' })
    flow.sent.length = 0
    flow.receive(request)
    expect(flow.sent).toEqual([{ gros: 'popup', v: 1, type: 'ready' }])
    expect(flow.root.dataset.step).toBe('signup')
  })

  it.each(['self', 'none'])(
    'ignores a recovery request from %s instead of the parent',
    (source) => {
      const flow = start('preview')
      flow.sent.length = 0
      flow.receive(request, source === 'self' ? flow.win : null)
      expect(flow.sent).toEqual([])
    }
  )

  it.each([
    null,
    {},
    { ...request, gros: 'other' },
    { ...request, v: 2 },
    { ...request, v: '1' },
    { gros: 'popup', type: 'preview_ready' },
    { gros: 'popup', v: 1 },
    { ...request, type: 'unknown' }
  ])('ignores a malformed or unrelated recovery message: %j', (data) => {
    const flow = start('preview')
    flow.sent.length = 0
    flow.receive(data)
    expect(flow.sent).toEqual([])
  })
})
