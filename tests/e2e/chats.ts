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
  await expect(
    page.getByText(/AI assistant is not connected to a model yet/)
  ).toBeVisible()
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
    await page
      .getByRole('button', { name: 'Campaign actions', exact: true })
      .click()
    const dialog = page.getByRole('dialog', {
      name: 'Propose a campaign change',
      exact: true
    })
    await dialog.getByLabel('Campaign', { exact: true }).selectOption(campaign)
    await dialog.getByLabel('Request', { exact: true }).selectOption(request)
    if (goal !== undefined)
      await dialog.getByLabel('New goal', { exact: true }).fill(goal)
    await dialog.getByLabel('Change request', { exact: true }).fill(question)
    await dialog
      .getByRole('button', { name: 'Propose change', exact: true })
      .click()
    await expect(dialog.getByText('Sent.', { exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: 'Done', exact: true }).click()
  } else {
    await (await context(page)).selectOption(campaign)
    const replies = page.getByText(
      /AI assistant is not connected to a model yet/
    )
    const previousReplies = await replies.count()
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
    await expect(replies).toHaveCount(previousReplies + 1)
  }
}
