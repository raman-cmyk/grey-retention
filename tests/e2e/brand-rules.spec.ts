import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { expect, test } from '@playwright/test'
import { startChat } from './chats'
import { newOwner } from './new-owner'

test('BRAND-RULES-001 the owner writes, changes and removes his do’s and don’ts, and says yes to one in a chat', async ({
  page
}) => {
  test.setTimeout(90_000)
  await newOwner(page, { prefix: 'rules', name: 'Juniper Field' })
  await page.goto('/brand')
  await page
    .getByRole('navigation', { name: 'Brand', exact: true })
    .getByRole('link', { name: 'Do’s and don’ts', exact: true })
    .click()
  await expect(page).toHaveURL(/\/brand\/rules$/, { timeout: 30_000 })
  const panel = (name: string) =>
    page.getByRole('region', { name, exact: true })
  const dos = panel('Do')
  const donts = panel('Don’t')
  // Nothing to fill in is open.
  await expect(dos.getByRole('textbox')).toHaveCount(0)
  await dos.getByRole('button', { name: 'Add a do' }).click()
  await dos.getByLabel('Always').fill('Sign every email “Mia from Juniper”')
  await dos.getByRole('button', { name: 'Save' }).click()
  await expect(dos.getByRole('listitem')).toHaveCount(1)
  await donts.getByRole('button', { name: 'Add a don’t' }).click()
  await donts.getByLabel('Never').fill('Never say “cheap” or “hurry”')
  await donts.getByRole('button', { name: 'Save' }).click()
  await expect(donts.getByText('Blocked: “cheap”, “hurry”')).toBeVisible()
  await donts.getByRole('button', { name: /^Edit/ }).click()
  await donts.getByLabel('Never').fill('Never say “cheap”')
  await donts.getByRole('button', { name: 'Save' }).click()
  await expect(
    donts.getByText('Blocked: “cheap”', { exact: true })
  ).toBeVisible()
  await dos.getByRole('button', { name: /^Remove/ }).click()
  await expect(dos.getByText('No rules yet')).toBeVisible()

  // GROS offers one under its answer (the answer is written by the test: no
  // live AI here). Nothing is a rule before his yes.
  await page.goto('/gros')
  await startChat(page, 'Never use the word bargain in our emails')
  const chat = new URL(page.url()).searchParams.get('chat')!
  const service = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
  const rule = 'Never use the word “bargain”.'
  const answerWith = async (offered: string, words: string[]) => {
    const written = await service
      .from('chat_messages')
      .update({
        body: JSON.stringify({
          format: 'gros-answer-v1',
          blocks: [
            { type: 'text', text: 'I took “bargain” out of the draft.' }
          ],
          source: 'Based on this conversation and your brand context.',
          rule: {
            id: randomUUID(),
            kind: 'dont',
            rule: offered,
            words,
            said: 'Never use the word bargain in our emails'
          }
        })
      })
      .eq('conversation_id', chat)
      .eq('role', 'assistant')
      .select('id')
    expect(written.error).toBeNull()
    expect(written.data).toHaveLength(1)
  }
  await answerWith(rule, ['bargain'])
  await page.reload()
  const offer = page.getByRole('region', { name: 'Save as a rule' })
  await expect(offer.getByText(rule)).toBeVisible()
  await offer.getByRole('button', { name: 'Save as a rule' }).click()
  await expect(offer.getByText('Saved in')).toBeVisible()
  // Answered stays answered.
  await page.reload()
  await expect(offer.getByText('Saved in')).toBeVisible()
  await expect(offer.getByRole('button')).toHaveCount(0)
  await offer.getByRole('link', { name: 'Do’s and don’ts' }).click()
  await expect(donts.getByText(rule)).toBeVisible()
  await expect(donts.getByText('Blocked: “bargain”')).toBeVisible()

  // “Only this time” is no rule, and stays answered too (GROS-PRIV-002).
  const declined = 'Never name our supplier.'
  await answerWith(declined, [])
  await page.goto(`/gros?chat=${chat}`)
  await expect(offer.getByText(declined)).toBeVisible()
  await offer.getByRole('button', { name: 'Only this time' }).click()
  await expect(offer.getByRole('status')).toHaveText('Only this time.')
  await page.reload()
  await expect(offer.getByRole('status')).toHaveText('Only this time.')
  await expect(offer.getByRole('button')).toHaveCount(0)
  await page.goto('/brand/rules')
  await expect(donts.getByText(rule)).toBeVisible()
  await expect(donts.getByText(declined)).toHaveCount(0)
})
