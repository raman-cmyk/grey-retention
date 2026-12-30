import { createClient } from '@supabase/supabase-js'
import { expect, test } from '@playwright/test'
import { startChat } from './chats'
import { newOwner } from './new-owner'

test('GROS-SMART-011 the owner says in a chat when he is closed and keeps those days free with one click', async ({
  page
}) => {
  test.setTimeout(90_000)
  const year = new Date().getUTCFullYear() + 1
  await newOwner(page, { prefix: 'gros-closed', name: 'Juniper Lane' })
  await page.goto('/gros')
  await startChat(page, 'We are closed 3 to 10 March')
  const chat = new URL(page.url()).searchParams.get('chat')!
  const service = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
  const days = { from: `${year}-03-03`, to: `${year}-03-10` }
  // The answer is written by the test: no live AI here.
  const written = await service
    .from('chat_messages')
    .update({
      body: JSON.stringify({
        format: 'gros-answer-v1',
        blocks: [{ type: 'text', text: 'Those days are not saved yet.' }],
        source: 'Based on this conversation and your brand context.',
        closed: days
      })
    })
    .eq('conversation_id', chat)
    .eq('role', 'assistant')
    .select('tenant_id')
  expect(written.error).toBeNull()
  expect(written.data).toHaveLength(1)
  const saved = async () => {
    const { data, error } = await service
      .from('closed_days')
      .select('starts_on,ends_on')
      .eq('tenant_id', written.data![0]!.tenant_id)
    expect(error).toBeNull()
    return data
  }
  await page.reload()
  const keep = page.getByRole('button', {
    name: new RegExp(
      `^No campaign emails: \\w{3} 3 March to \\w{3} 10 March ${year}$`
    )
  })
  await expect(keep).toBeVisible()
  // Offered is not saved.
  expect(await saved()).toEqual([])
  await keep.click()
  await expect(
    page.getByText('New plans have no emails on these days.')
  ).toBeVisible()
  expect(await saved()).toEqual([{ starts_on: days.from, ends_on: days.to }])
  // A second click, also after a reload, never saves them twice.
  await page.reload()
  await keep.click()
  await expect(page.getByText(/already saved\.$/)).toBeVisible()
  expect(await saved()).toHaveLength(1)
  // They are on his page, where he can remove them.
  await page.goto('/settings/holidays')
  const dates = page.getByRole('region', { name: 'Your dates' })
  await expect(dates.getByText('No campaign emails')).toBeVisible()
  page.once('dialog', (dialog) => void dialog.accept())
  await dates.getByRole('button', { name: /^Delete: Closed/ }).click()
  await expect(dates.getByText('Deleted.', { exact: true })).toBeVisible()
  await expect(dates.getByText('No dates yet.')).toBeVisible()
  expect(await saved()).toEqual([])
})
