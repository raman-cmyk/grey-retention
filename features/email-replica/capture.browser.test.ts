// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { captureCrops, captureDesign } from './capture'
import { contactSheetHtml } from './designer/sheet'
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
    it('measures actual source/candidate geometry and desktop columns without utility controls', async () => {
      const body = `<table role="presentation" width="600" style="width:100%;max-width:600px"><tr data-gr-section="1"><td style="padding:20px"><h1>Our collection</h1><a>Explore the collection</a><p><a>Unsubscribe</a> <a>Manage preferences</a> <a>View in browser</a> <a>Privacy policy</a> <a>Terms of service</a> <a>IG</a> <a>FB</a> <a>TikTok</a> <a>YouTube</a></p></td></tr><tr data-gr-section="2"><td><table role="presentation" width="100%"><tr><td width="50%"><p>First product</p><a>Shop the first product</a></td><td width="50%"><p>Second product</p><a>Shop the second product</a></td></tr></table></td></tr></table>`
      const source = await captureDesign(
        `<html><body style="margin:0">${body}</body></html>`
      )
      const candidate = await captureDesign(
        `<html><body style="margin:0">${body.replaceAll('data-gr-section', 'data-replica-section')}</body></html>`
      )
      expect(source.sections?.map((s) => s.ordinal)).toEqual([1, 2])
      expect(source.sections?.[0]).toMatchObject({ columns: 1 })
      expect(source.sections?.[0]?.headings).toHaveLength(1)
      expect(source.sections?.[0]?.buttons).toHaveLength(1)
      expect(source.sections?.[0]?.textLength).toBeGreaterThan(20)
      expect(source.sections?.[1]).toMatchObject({ columns: 2 })
      expect(source.sections?.[1]?.buttons).toHaveLength(2)
      expect(source.overflow).toBe(false)
      expect(candidate.sections).toEqual(source.sections)
    }, 40000)
    it('proves hidden CSS ordinals without treating zero size as proof of hidden content', async () => {
      const result = await captureDesign(
        `<html><body style="margin:0"><table role="presentation" width="600"><tr data-gr-section="1"><td><h1>Visible heading</h1></td></tr><tr data-gr-section="2" style="display:none"><td><p>Hidden mobile alternate</p></td></tr><tr data-gr-section="3"><td style="height:0;font-size:0;line-height:0;padding:0"></td></tr><tr style="opacity:0"><td data-gr-section="4"><p>Hidden by ancestor</p></td></tr></table></body></html>`
      )
      expect(result.sections?.map((s) => s.ordinal)).toEqual([1])
      expect(result.hiddenSections).toEqual([2, 4])
    }, 40000)
    it('excludes identified icons but preserves product photos and unknown small images', async () => {
      const image = (attrs: string) =>
        `<img src="data:image/png;base64,${png}" ${attrs}>`
      const result = await captureDesign(
        `<html><body style="margin:0"><table role="presentation" width="600"><tr data-gr-section="1"><td><p>A note from the brand</p>${image('alt="Instagram icon" width="24" height="24"')}<a aria-label="Visit Facebook">${image('alt="" width="24" height="24"')}</a><a title="Privacy policy">${image('alt="" width="24" height="24"')}</a>${image('alt="Everyday product" width="240" height="240"')}${image('alt="Small product" width="40" height="40"')}${image('alt="" width="24" height="24"')}${image('alt="Instagram-inspired bracelet" width="40" height="40"')}</td></tr></table></body></html>`
      )
      expect(result.sections?.[0]?.images).toHaveLength(4)
      expect(result.sections?.[0]?.images.map((p) => p.width)).toEqual([
        240, 40, 24, 40
      ])
    }, 40000)
    it('excludes utility-only social cells from product columns', async () => {
      const result = await captureDesign(
        `<html><body style="margin:0"><table role="presentation" width="600"><tr data-gr-section="1"><td><p>Our brand signoff</p><table role="presentation" width="100%"><tr>${['Instagram', 'Facebook', 'TikTok', 'YouTube'].map((social) => `<td width="25%"><a aria-label="Visit ${social}"><img src="data:image/png;base64,${png}" alt="${social} icon" width="24" height="24"></a></td>`).join('')}</tr></table></td></tr></table></body></html>`
      )
      expect(result.sections?.[0]).toMatchObject({
        columns: 1,
        images: [],
        buttons: []
      })
    }, 40000)
    it('cuts a saved reference into its sections and draws a photo contact sheet (DES-V2-001)', async () => {
      const shot = await captureDesign(
        '<html><body style="margin:0"><div style="height:300px;background:#ff0000"></div><div style="height:500px;background:#0000ff"></div></body></html>'
      )
      const jpegHeight = (bytes: Uint8Array) => {
        for (let i = 2; i < bytes.length - 8; i++)
          if (
            bytes[i] === 0xff &&
            (bytes[i + 1] === 0xc0 || bytes[i + 1] === 0xc2)
          )
            return (bytes[i + 5]! << 8) | bytes[i + 6]!
        return -1
      }
      const crops = await captureCrops(shot.bytes, shot.width, [
        { y: 0, height: 300 },
        { y: 300, height: 500 }
      ])
      expect(crops).toHaveLength(2)
      expect(crops.map(jpegHeight)).toEqual([300, 500])
      const sheet = await captureDesign(
        contactSheetHtml([
          {
            id: 'P1',
            url: `data:image/png;base64,${png}`,
            label: 'P1 · lifestyle'
          },
          {
            id: 'C1',
            url: `data:image/png;base64,${png}`,
            label: 'C1 · cutout'
          }
        ]),
        600
      )
      expect(sheet.width).toBe(600)
      expect(sheet.height).toBeGreaterThan(150)
    }, 60000)
  }
)
