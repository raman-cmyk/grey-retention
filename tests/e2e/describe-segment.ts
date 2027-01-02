import { expect, type Locator, type Page } from '@playwright/test'

/** GROS's answers about segments, made up: no AI and no Klaviyo. */
export async function mockSegments(page: Page) {
  const asked: { op: string }[] = []
  const name = 'Christmas buyers'
  await page.route('**/api/v1/campaign-segments', (route) => {
    const request = route.request().postDataJSON()
    asked.push(request)
    if (request.op === 'describe' || request.op === 'propose')
      return route.fulfill({
        json: {
          ...(request.op === 'propose'
            ? {
                proposed: {
                  id: 'gros:proposed-audience',
                  label: name,
                  people: null,
                  proposal: {
                    words: request.words,
                    segment: {
                      name,
                      include: [
                        {
                          kind: 'purchased_between',
                          from: '2026-12-20',
                          to: '2026-12-27'
                        }
                      ],
                      exclude: [{ kind: 'country', countries: ['CA'] }]
                    }
                  }
                }
              }
            : {}),
          proposal: {
            segment: {
              name,
              include: [
                {
                  kind: 'purchased_between',
                  from: '2026-12-20',
                  to: '2026-12-27'
                }
              ],
              exclude: [{ kind: 'country', countries: ['CA'] }]
            },
            who: [
              'placed an order from December 20, 2026 to December 27, 2026'
            ],
            not: ['live in Canada']
          }
        }
      })
    return route.fulfill({
      json:
        request.op === 'create'
          ? { made: { id: 'NewSeg', label: name } }
          : { people: 1240 }
    })
  })
  return { asked, name }
}

/** Opens the small window, makes the segment, and checks each button. */
export async function describeSegment(
  page: Page,
  from: Locator,
  shots?: string
) {
  const shot = async (step: string) => {
    if (shots) await page.screenshot({ path: `${shots}-${step}.png` })
  }
  await from.getByRole('button', { name: 'Describe a segment' }).click()
  const box = page.getByRole('dialog', { name: 'Describe a segment' })
  await expect(box).toBeVisible()
  const seen = async (dialog: Locator, name: string) => {
    for (const size of [
      { width: 1280, height: 620 },
      { width: 1470, height: 775 }
    ]) {
      await page.setViewportSize(size)
      for (const button of [name, 'Close segment'])
        await expect(
          dialog.getByRole('button', { name: button })
        ).toBeInViewport({ ratio: 1 })
    }
  }
  const preview =
    (await box
      .getByRole('button', { name: 'Preview audience', exact: true })
      .count()) > 0
  const submit = preview ? 'Preview audience' : 'Make segment'
  await seen(box, submit)
  await shot('describe')
  await box
    .getByLabel('Describe the people')
    .fill('Everyone who bought during Christmas, but not in Canada')
  await shot('typed')
  await box.getByRole('button', { name: submit }).click()
  const ready = page.getByRole('dialog', {
    name: preview ? 'Proposed audience' : 'Segment ready'
  })
  await expect(
    ready.getByText(preview ? /Audience estimate unavailable/ : /1,240 people/)
  ).toBeVisible()
  await expect(ready.getByText('live in Canada')).toBeVisible()
  await seen(ready, 'Done')
  await shot('ready')
  await ready.getByRole('button', { name: 'Done' }).click()
  await expect(ready).toHaveCount(0)
}
