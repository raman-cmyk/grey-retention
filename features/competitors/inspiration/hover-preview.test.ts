// @vitest-environment node
import { createHash } from 'node:crypto'
import { runInNewContext } from 'node:vm'
import { expect, it, vi } from 'vitest'
import { originalPreviewHtml } from '@/features/competitors/inbox/original-preview-html'
import {
  hoverPreview,
  hoverPreviewMessage,
  hoverPreviewScript
} from './hover-preview'

it('allows only the fixed helper in an opaque thumbnail; the full original remains script-free', () => {
  const original = originalPreviewHtml(
    '<script>alert(1)</script><p onclick="bad()">Saved email</p>'
  )
  const preview = hoverPreview(original)
  const hash = createHash('sha256').update(hoverPreviewScript).digest('base64')
  expect(preview.sandbox).toBe('allow-scripts')
  expect(preview.sandbox).not.toContain('allow-same-origin')
  expect(preview.html).toContain(`script-src 'sha256-${hash}'`)
  expect(preview.html.match(/<script>/g)).toHaveLength(1)
  expect(preview.html).not.toMatch(
    /alert\(1\)|onclick|unsafe-eval|script-src 'unsafe-inline'/
  )
  expect(preview.html).toContain("connect-src 'none'")
  expect(preview.html).toContain("form-action 'none'")
  expect(original).toContain("script-src 'none'")
  expect(original).not.toContain('<script>')
})

it('leaves documents outside the canonical sanitizer fully sandboxed', () => {
  const raw = '<script>untrusted()</script><p>Raw input</p>'
  expect(hoverPreview(raw)).toEqual({ html: raw, sandbox: '' })
})

function runtime(distance = 2500) {
  const cancel = vi.fn()
  const animate = vi.fn(() => ({ cancel }))
  const listeners: Record<string, (event?: unknown) => void> = {}
  const parent = {}
  const motion = {
    matches: false,
    addEventListener: vi.fn((name, callback) => {
      listeners['motion'] = callback
    })
  }
  const document = {
    hidden: false,
    body: { animate },
    documentElement: { scrollHeight: distance + 1500 },
    addEventListener: vi.fn((name, callback) => {
      listeners[name] = callback
    })
  }
  runInNewContext(hoverPreviewScript, {
    parent,
    document,
    innerHeight: 1500,
    matchMedia: () => motion,
    addEventListener: (name: string, callback: (event?: unknown) => void) => {
      listeners[name] = callback
    }
  })
  const message = (active: unknown, source = parent) =>
    listeners.message!({ source, data: { type: hoverPreviewMessage, active } })
  return { animate, cancel, listeners, motion, document, message }
}

it('starts only for a parent hover command, reaches the bottom once, and resets on leave', () => {
  const r = runtime()
  expect(r.animate).not.toHaveBeenCalled()
  r.message(true, {})
  r.message('true')
  expect(r.animate).not.toHaveBeenCalled()
  r.message(true)
  expect(r.animate).toHaveBeenCalledWith(
    [{ transform: 'translateY(0)' }, { transform: 'translateY(-2500px)' }],
    { duration: (2500 / 90) * 1000, easing: 'linear', fill: 'forwards' }
  )
  r.message(true)
  expect(r.animate).toHaveBeenCalledTimes(1)
  r.message(false)
  expect(r.cancel).toHaveBeenCalledOnce()
  r.message(true)
  expect(r.animate).toHaveBeenCalledTimes(2)
})

it('does not move short emails, reduced-motion previews or hidden documents', () => {
  const short = runtime(0)
  short.message(true)
  expect(short.animate).not.toHaveBeenCalled()
  const r = runtime()
  r.motion.matches = true
  r.message(true)
  expect(r.animate).not.toHaveBeenCalled()
  r.motion.matches = false
  r.document.hidden = true
  r.message(true)
  expect(r.animate).not.toHaveBeenCalled()
  r.document.hidden = false
  r.message(true)
  r.listeners.motion!()
  expect(r.cancel).toHaveBeenCalledOnce()
  r.message(true)
  r.listeners.visibilitychange!()
  expect(r.cancel).toHaveBeenCalledTimes(2)
})
