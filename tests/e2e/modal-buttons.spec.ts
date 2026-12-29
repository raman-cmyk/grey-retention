import { createHash, randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { newOwner } from './new-owner'

// UI-MODAL-001: the owner never scrolls to find the main button of a window.
const laptops = [
  { width: 1470, height: 775 },
  { width: 1280, height: 620 }
]

/** On top at its centre and at both edges, inside the window. */
async function inView(button: Locator, message: string) {
  await expect(button).toBeVisible()
  await expect
    .poll(
      () =>
        button.evaluate((el) => {
          const box = el.getBoundingClientRect()
          const edge = el.closest('dialog')!.getBoundingClientRect()
          return [box.top + 4, box.top + box.height / 2, box.bottom - 4].every(
            (y) =>
              y > edge.top &&
              y < edge.bottom &&
              el.contains(
                document.elementFromPoint(box.left + box.width / 2, y)
              )
          )
        }),
      { message }
    )
    .toBe(true)
}

async function seesButton(page: Page, dialog: Locator, name: string | RegExp) {
  for (const size of laptops) {
    await page.setViewportSize(size)
    const button = dialog.getByRole('button', { name, exact: true }).last()
    const close = dialog.getByRole('button', { name: 'Close campaign planner' })
    // Wherever the window is scrolled to, both stay in view.
    for (const place of ['bottom', 'top'] as const) {
      await dialog.evaluate(
        (el, to) => el.scrollTo(0, to === 'top' ? 0 : el.scrollHeight),
        place
      )
      await inView(button, `${name} at ${size.width}×${size.height}, ${place}`)
      await inView(close, `Close at ${size.width}×${size.height}, ${place}`)
    }
  }
  await page.setViewportSize(laptops[0]!)
}

test('every step of the campaign windows shows its main button without scrolling', async ({
  page
}) => {
  test.slow()
  const owner = await newOwner(page, { prefix: 'modal', name: 'Modal studio' })
  const tenant = (await owner.from('tenants').select('id').single()).data!
  const actor = (await owner.auth.getUser()).data.user!
  const service = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  )
  // Six followed-brand emails, so the design gallery is taller than a laptop.
  const mark = randomUUID()
  const capture = await service
    .from('competitor_captures')
    .insert({
      domain: `modal-${mark.slice(0, 8)}.test`,
      brand_name: 'Modal competitor',
      status: 'live',
      subscription_status: 'subscribed',
      synthetic: false
    })
    .select('id')
    .single()
  expect(capture.error).toBeNull()
  const mailbox = await service
    .from('inbox_mailboxes')
    .upsert({ key: 'fake', transport: 'fake' }, { onConflict: 'key' })
    .select('id')
    .single()
  expect(mailbox.error).toBeNull()
  const emails = Array.from({ length: 6 }, (_, index) => ({
    id: randomUUID(),
    subject: `Modal fixture email ${index}`,
    received_at: new Date(Date.now() - index * 60_000).toISOString()
  }))
  for (const { error } of [
    await service.from('competitor_subscriptions').insert({
      tenant_id: tenant.id,
      capture_id: capture.data!.id,
      created_by: actor.id,
      label: 'Modal competitor'
    }),
    await service.from('inbox_messages').insert(
      emails.map((email, index) => ({
        ...email,
        mailbox_id: mailbox.data!.id,
        uidvalidity: Number.parseInt(mark.slice(0, 8), 16) + 1,
        uid: index + 1,
        message_key: createHash('sha256').update(email.id).digest('hex'),
        state: 'too_large',
        raw_bytes: 1,
        synthetic: false
      }))
    ),
    await service.from('competitor_emails').insert(
      emails.map((email) => ({
        capture_id: capture.data!.id,
        id: randomUUID(),
        inbox_message_id: email.id,
        external_id: email.id,
        received_at: email.received_at,
        subject: email.subject,
        text_content: email.subject,
        safe_html: `<p>${email.subject}</p>`,
        format_override: 'design',
        micro: {},
        synthetic: false
      }))
    )
  ])
    expect(error).toBeNull()
  const setupCalls: string[] = []
  await page.route('**/api/v1/campaign-setups', async (route) => {
    const request = route.request().postDataJSON()
    setupCalls.push(request.op)
    if (request.op === 'options')
      return route.fulfill({
        json: {
          options: {
            timezone: 'UTC',
            products: Array.from({ length: 8 }, (_, i) => ({
              id: `p${i}`,
              title: `Fixture balm ${i}`
            })),
            audiences: [{ id: 'Engaged90', label: 'Engaged 90 days' }],
            offers: []
          }
        }
      })
    return route.abort()
  })

  await page.goto('/plan')
  const dialog = page.locator('dialog[open]').last()
  const shelf = page.getByRole('region', { name: 'Launch a sequence' })
  await shelf.getByRole('button', { name: 'Product drop', exact: true }).click()
  await seesButton(page, dialog, 'Next')
  await dialog.getByRole('button', { name: /^See all/ }).click()
  await seesButton(page, dialog, 'Next')
  for (const heading of [
    'How many messages?',
    'Tell GROS about the launch',
    'Steal a design'
  ]) {
    await dialog.getByRole('button', { name: 'Next', exact: true }).click()
    await expect(dialog.getByRole('heading', { name: heading })).toBeVisible()
    await seesButton(page, dialog, 'Next')
  }
  await dialog.getByRole('button', { name: 'I’ll pick' }).click()
  await seesButton(page, dialog, 'Next')
  await dialog.getByRole('button', { name: 'Next', exact: true }).click()
  await seesButton(page, dialog, 'Set it up')
  await dialog.getByRole('button', { name: 'Set it up' }).click()
  await expect(
    dialog.getByLabel(/^Launch details|^Tell GROS what/)
  ).toBeVisible()
  await seesButton(page, dialog, 'Review')

  for (const [option, button] of [
    ['Plan my month', 'Plan my month'],
    ['Send an email', 'Pick a design']
  ] as const) {
    await page.goto('/plan')
    await page.getByRole('button', { name: 'New', exact: true }).click()
    await dialog.getByRole('button', { name: option, exact: true }).click()
    await expect(
      dialog.getByRole('button', { name: 'Close campaign planner' })
    ).toBeVisible()
    await seesButton(page, dialog, button)
  }

  // CAMP-SEND-001: the steps lead one email from the questions to Check.
  setupCalls.length = 0
  const pick = dialog.getByRole('button', { name: 'Pick a design' })
  await dialog.getByRole('button', { name: 'A sale' }).click()
  await dialog.getByRole('button', { name: 'Fixture balm 1' }).click()
  await dialog.getByRole('button', { name: 'No code' }).click()
  await expect(pick).toBeDisabled()
  await dialog.getByLabel('What is the deal?').fill('Lower prices all week.')
  await dialog.getByLabel('Who gets it?').selectOption('Engaged90')
  await seesButton(page, dialog, 'Pick a design')
  await pick.click()
  await expect(dialog.getByRole('article').first()).toBeAttached()
  await seesButton(page, dialog, 'Use this design')
  await dialog.getByRole('article').first().getByRole('button').first().click()
  await dialog.getByRole('button', { name: 'Use this design' }).click()
  await expect(dialog.getByLabel('Brief')).toHaveValue(
    'A sale. Lower prices all week.'
  )
  await seesButton(page, dialog, 'Design it right now')
  await dialog.getByRole('button', { name: 'Describe', exact: true }).click()
  await expect(dialog.getByLabel('What is the deal?')).toHaveValue(
    'Lower prices all week.'
  )
  expect(setupCalls.every((op) => op === 'options')).toBe(true)

  await page.goto('/plan')
  await page
    .getByRole('region', { name: 'Find a campaign design' })
    .getByRole('button', { name: 'See all' })
    .click()
  await expect(dialog.getByRole('article').nth(5)).toBeAttached()
  await seesButton(page, dialog, 'Steal this email')
  await dialog.getByRole('article').first().getByRole('button').first().click()
  await dialog.getByRole('button', { name: 'Steal this email' }).click()
  await seesButton(page, dialog, 'Design it right now')
})
