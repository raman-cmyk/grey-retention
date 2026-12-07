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

/** Send in the simplified composer and wait for its persisted reply. */
export async function ask(page: Page, { question }: { question: string }) {
  const replies = page.getByText(/AI assistant is not connected to a model yet/)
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
