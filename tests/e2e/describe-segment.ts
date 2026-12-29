import { expect, type Locator, type Page } from '@playwright/test'

/** GROS's answers about segments, made up: no AI and no Klaviyo. */
export async function mockSegments(page: Page) {
  const asked: { op: string }[] = []
  const name = 'Christmas buyers · Engaged 90 days'
  await page.route('**/api/v1/campaign-segments', (route) => {
    const request = route.request().postDataJSON()
    asked.push(request)
    if (request.op === 'describe')
      return route.fulfill({
        json: {
          proposal: {
            segment: {
              name,
              include: [
                {
                  kind: 'purchased_between',
                  from: '2026-12-20',
                  to: '2026-12-27'
                },
                {
                  kind: 'engaged',
                  action: 'opened_or_clicked',
                  withinDays: 90
                }
              ],
              exclude: [{ kind: 'country', countries: ['CA'] }]
            },
            who: [
              'placed an order from December 20, 2026 to December 27, 2026'
            ],
            not: ['live in Canada'],
            added: 'opened or clicked an email in the last 90 days',
            order: {
              on: false,
              only: false,
              segment: {
                name: 'Christmas buyers · Order update',
                include: [{ kind: 'purchased', atLeast: 1, withinDays: 60 }],
                exclude: [{ kind: 'country', countries: ['CA'] }]
              }
            },
            leftOut: null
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
  await seen(box, 'Show the rules')
  await shot('describe')
  await box
    .getByLabel('Describe the people')
    .fill('Everyone who bought during Christmas, but not in Canada')
  await box.getByRole('button', { name: 'Show the rules' }).click()
  await expect(box.getByText('GROS also adds:')).toBeVisible()
  await seen(box, 'Make segment')
  await shot('rules')
  // Enter here must not submit the window underneath.
  await box.getByLabel(/news about their order/).press('Enter')
  await expect(box).toBeVisible()
  await box.getByLabel(/news about their order/).check()
  await expect(box.getByText(/even if they never open/)).toBeVisible()
  await seen(box, 'Make segment')
  await shot('order')
  await box.getByLabel(/news about their order/).uncheck()
  await box.getByRole('button', { name: 'Make segment' }).click()
  const ready = page.getByRole('dialog', { name: 'Segment ready' })
  await expect(ready.getByText(/1,240 people/)).toBeVisible()
  await seen(ready, 'Done')
  await shot('ready')
  await ready.getByRole('button', { name: 'Done' }).click()
  await expect(ready).toHaveCount(0)
}
