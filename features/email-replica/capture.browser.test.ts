// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { captureDesign } from './capture'
const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=='
describe.skipIf(process.env.REPLICA_BROWSER !== 'on')(
  'on-demand serverless Chromium capture',
  () => {
    it('captures the whole email beyond the first viewport and renders the phone width', async () => {
      const html = `<html><body style="margin:0"><div style="width:100%;max-width:600px;background:#e5eccf;height:2200px"><h1>Full design</h1><img alt="Synthetic pixel" src="data:image/png;base64,${png}" width="400" height="300" style="max-width:100%"><p style="margin-top:1300px">Bottom section</p></div></body></html>`
      const result = await captureDesign(html)
      expect(result.width).toBe(600)
      expect(result.height).toBeGreaterThanOrEqual(2200)
      expect(result.bytes[0]).toBe(255)
      const phone = await captureDesign(html, 375)
      expect(phone.width).toBe(375)
    }, 40000)
  }
)
