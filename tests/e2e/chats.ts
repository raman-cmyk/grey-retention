import { expect, type Page } from '@playwright/test'

/** A message creates a named private chat; sharing stays explicit. */
export async function startChat(
  page: Page,
  name: string,
  who: 'private' | 'shared' = 'private'
) {
  await page.getByRole('link', { name: 'New chat', exact: true }).click()
  await expect(page).toHaveURL(/\/gros$/)
  await page.getByLabel('Your question', { exact: true }).fill(name)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page).toHaveURL(/\/gros\?chat=/)
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  if (who === 'shared') {
    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: 'Share chat', exact: true }).click()
    await expect(
      page.getByRole('button', { name: 'Make private', exact: true })
    ).toBeVisible()
  }
}

async function context(page: Page) {
  const field = page.getByLabel('Campaign context', { exact: true })
  if (!(await field.isVisible()))
    await page
      .getByRole('form', { name: 'Message GROS' })
      .getByRole('button')
      .first()
      .click()
  return field
}
export async function firstCampaign(page: Page) {
  const field = await context(page)
  const value = await field.locator('option').nth(1).getAttribute('value')
  expect(value).toBeTruthy()
  return value!
}
export async function ask(
  page: Page,
  {
    campaign,
    question,
    request,
    goal
  }: { campaign: string; question: string; request?: string; goal?: string }
) {
  if (request && request !== 'explain') {
    const details = page
      .locator('details')
      .filter({ has: page.getByText('Campaign actions', { exact: true }) })
    if ((await details.getAttribute('open')) === null)
      await page.getByText('Campaign actions', { exact: true }).click()
    await page.getByLabel('Campaign', { exact: true }).selectOption(campaign)
    await page.getByLabel('Request', { exact: true }).selectOption(request)
    if (goal !== undefined)
      await page.getByLabel('New goal', { exact: true }).fill(goal)
    await page.getByLabel('Change request', { exact: true }).fill(question)
    await page
      .getByRole('button', { name: 'Propose change', exact: true })
      .click()
    await expect(page.getByText('Sent.', { exact: true })).toBeVisible()
    await page.getByText('Campaign actions', { exact: true }).click()
  } else {
    await (await context(page)).selectOption(campaign)
    await page.getByLabel('Your question', { exact: true }).fill(question)
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(
      page
        .getByRole('list', { name: 'Messages', exact: true })
        .getByText(question, { exact: true })
    ).toBeVisible()
    await expect(page.getByLabel('Your question', { exact: true })).toHaveValue(
      ''
    )
  }
}
