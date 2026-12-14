// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from '@playwright/test'
import { compileReplica } from './compile'
import { unknownFacts } from '@/features/email/assembly/inputs'
import { previewFooterTags } from '@/features/email/blocks/klaviyo-tags'
import { originalPreviewHtml } from '@/features/competitors/inbox/original-preview-html'

describe.skipIf(process.env.REPLICA_BROWSER !== 'on')(
  'replica rendered email',
  () => {
    let browser: Browser
    beforeAll(async () => {
      browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
        env: { PATH: process.env.PATH ?? '' }
      })
    })
    afterAll(async () => {
      await browser?.close()
    })
    it.each([600, 375])(
      'keeps the generated email readable and within a %ipx inbox',
      async (width) => {
        const html = compileReplica(
          {
            subject: 'Your next staple',
            preview: 'An everyday collection',
            limitations: [],
            sections: [
              {
                ordinal: 1,
                purpose: 'Hero',
                html: '<h1 style="margin:0;padding:24px;font-size:32px">An everyday collection</h1>'
              },
              {
                ordinal: 2,
                purpose: 'Two columns',
                html: '<table role="presentation" width="100%"><tr><td class="replica-column" width="50%" style="padding:24px;font-size:16px">The first product</td><td class="replica-column" width="50%" style="padding:24px;font-size:16px">The second product</td></tr></table>'
              }
            ]
          },
          {
            brand: {
              name: 'Synthetic Brand',
              site: 'https://brand.example',
              font: 'Arial',
              ink: '#111111',
              background: '#ffffff',
              accent: '#24533d',
              dark: '#112211'
            },
            products: [],
            facts: unknownFacts
          }
        )
        const page = await browser.newPage({ viewport: { width, height: 900 } })
        await page.route('**/*', (route) => route.abort())
        await page.setContent(
          originalPreviewHtml(previewFooterTags(html, 'Synthetic Brand'))
        )
        expect(await page.locator('h1').innerText()).toBe(
          'An everyday collection'
        )
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth
          )
        ).toBe(true)
        const columns = await page
          .locator('.replica-column')
          .evaluateAll((nodes) =>
            nodes.map((n) => ({
              x: n.getBoundingClientRect().x,
              y: n.getBoundingClientRect().y,
              font: parseFloat(getComputedStyle(n).fontSize)
            }))
          )
        expect(columns.every((c) => c.font >= 14)).toBe(true)
        if (width === 375) expect(columns[1]!.y).toBeGreaterThan(columns[0]!.y)
        else expect(columns[1]!.x).toBeGreaterThan(columns[0]!.x)
        await page.close()
      }
    )
  }
)
