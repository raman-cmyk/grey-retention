import { randomBytes, randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { newOwner } from './new-owner'

// A key in Klaviyo's format; the fake adapter connects it to sample data.
const sampleKey = () =>
  `pk_${randomBytes(24).toString('base64url').replace(/[-_]/g, 'x').slice(0, 30)}`
const shots = process.env.LIVE_EDIT_SHOTS

test('FLOW-EDIT-001 the owner edits a live flow, checks old and new, and leaves a change out', async ({
  page
}) => {
  const owner = await newOwner(page, {
    prefix: 'live-edit',
    name: 'Mat studio'
  })
  const tenant = (await owner.from('tenants').select('id').single()).data!
  await page.goto('/settings#klaviyo')
  const card = page.getByRole('region', { name: 'Klaviyo', exact: true })
  await card.getByLabel('Private API key', { exact: true }).fill(sampleKey())
  await card.getByRole('button', { name: 'Connect Klaviyo' }).click()
  await expect(
    card.getByText(/Klaviyo connected with sample data/)
  ).toBeVisible()

  await page.goto('/journey/FlwChk')
  if (shots) {
    await page.goto('/journey/FlwChk?message=C4')
    await page.locator('iframe').first().waitFor()
    await page.screenshot({ path: `${shots}/0-flow.png`, fullPage: true })
  }
  await page.getByRole('link', { name: 'Edit', exact: true }).click()
  await expect(page).toHaveURL(/\/journey\/FlwChk\/edit/)
  const chat = page.getByRole('region', { name: 'Talk to GROS' })
  await expect(chat.getByText(/It keeps sending as it is/)).toBeVisible()

  // Clicking a piece of the email makes the next words about it.
  await page
    .getByRole('link', { name: /^Email, 3.*h.*Your order is waiting/ })
    .click()
  const frame = page.frameLocator('iframe[title="Your order is waiting"]')
  await frame.getByRole('heading', { name: 'Your order is waiting' }).click()
  await expect(
    chat.getByRole('button', { name: 'Not about this part' })
  ).toBeVisible()

  // Without an AI, GROS says so and nothing changes.
  const box = chat.getByLabel('Message GROS')
  await box.fill('Say it is still there')
  await chat.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(
    chat.getByText(
      'I could not answer just now. Nothing was changed. Try again.'
    )
  ).toBeVisible()
  await expect(box).toHaveValue('Say it is still there')
  await expect(page.getByRole('link', { name: /^Review/ })).toHaveCount(0)

  // The changes as GROS keeps them after such a message.
  const change = (
    ask: string,
    words: string,
    step: string,
    place: string,
    label: string,
    what: object
  ) => ({ id: randomUUID(), ask, words, step, place, label, out: false, what })
  const second = randomUUID()
  const subject = 'Your order is waiting'
  const saved = await owner.rpc(
    'save_live_flow_draft' as never,
    {
      t: tenant.id,
      flow: 'FlwChk',
      seen: 0,
      changes: [
        change(
          randomUUID(),
          'Say it is still there',
          'C4',
          '3.5 h email',
          'Headline: We kept it for you',
          {
            kind: 'email',
            template: 'TC4',
            edits: [
              { do: 'words', at: 1, from: subject, to: 'We kept it for you' }
            ]
          }
        ),
        change(
          second,
          'Turn off the text and send the last one a day later',
          'C2',
          '30 min text',
          'Turned off',
          { kind: 'status', from: 'live', to: 'draft' }
        ),
        change(
          second,
          'Turn off the text and send the last one a day later',
          'C5',
          'Flow',
          'Wait before the Day 1 email: 2 days, was 1 day',
          { kind: 'wait', from: 1440, to: 2880 }
        )
      ]
    } as never
  )
  expect(saved.error).toBeNull()
  await page.goto('/journey/FlwChk/edit?message=C4')
  await expect(page.getByText('Your changes are not live yet')).toBeVisible()
  await expect(
    page.getByRole('link', { name: /30 min.*Turned off/ })
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: /Day 2.*Was Day 1/ })
  ).toBeVisible()
  await expect(
    frame.getByRole('heading', { name: 'We kept it for you' })
  ).toBeVisible()
  if (shots) await page.screenshot({ path: `${shots}/1-edit.png` })
  await page.getByRole('button', { name: 'Live now' }).click()
  await expect(
    page
      .frameLocator('iframe[title="Your order is waiting, live now"]')
      .getByRole('heading', { name: subject })
  ).toBeVisible()

  // Send to my phone: his own address is filled in; sample data sends nothing.
  await page.getByRole('button', { name: 'Send to my phone' }).click()
  const send = page.getByRole('dialog', { name: 'Send to my phone' })
  await expect(
    send.getByText('This is the version that is live now.')
  ).toBeVisible()
  await expect(send.getByLabel('Your email')).toHaveValue(/@/)
  if (shots) await page.screenshot({ path: `${shots}/3-phone.png` })
  await send.getByRole('button', { name: 'Send test email' }).click()
  await expect(
    send.getByText('Connect your own Klaviyo first. This is sample data.')
  ).toBeVisible()
  await send.getByRole('button', { name: 'Close' }).click()
  await expect(send).toBeHidden()

  // Every important button is in view on a small laptop too.
  for (const size of [
    { width: 1470, height: 775 },
    { width: 1280, height: 620 }
  ]) {
    await page.setViewportSize(size)
    for (const it of [
      page.getByRole('link', { name: 'Close' }),
      page.getByRole('link', { name: 'Review 3 changes' }),
      page.getByRole('button', { name: 'Send to my phone' }),
      box
    ])
      await expect(it).toBeInViewport({ ratio: 1 })
    if (shots)
      await page.screenshot({ path: `${shots}/1-edit-${size.width}.png` })
  }

  await page.getByRole('link', { name: 'Review 3 changes' }).click()
  const check = page.getByRole('region', { name: 'Check your changes' })
  await expect(check.getByText('Headline: We kept it for you')).toBeVisible()
  await expect(
    check.getByText('For people who enter the flow from now on')
  ).toBeVisible()
  await expect(
    page
      .frameLocator('iframe[title="New email"]')
      .getByRole('heading', { name: 'We kept it for you' })
  ).toBeVisible()
  // Sample data never goes live.
  await expect(
    check.getByText('This is sample data. Connect your own Klaviyo to push.')
  ).toBeInViewport({ ratio: 1 })
  if (shots)
    for (const width of [1470, 1280]) {
      await page.setViewportSize({ width, height: width === 1470 ? 775 : 620 })
      await page.screenshot({ path: `${shots}/2-check-${width}.png` })
    }

  await check.getByRole('button', { name: /^Leave out: Headline/ }).click()
  await expect(check.getByText('Left out')).toBeVisible()
  await check.getByRole('link', { name: 'Flow', exact: true }).click()
  await expect(page.getByRole('group', { name: 'New' })).toContainText(
    'Day 2 email'
  )
  if (shots) await page.screenshot({ path: `${shots}/2-check-flow.png` })

  // Undo takes back everything one message changed.
  await page.getByRole('link', { name: 'Back to editing' }).click()
  await expect(
    page.getByRole('link', { name: 'Review 2 changes' })
  ).toBeVisible()
  await chat.getByRole('button', { name: /^Undo: Turn off the text/ }).click()
  await expect(
    page.getByRole('link', { name: 'Review', exact: true })
  ).toBeVisible()
  await expect(page.getByRole('link', { name: /Was Day 1/ })).toHaveCount(0)
})
