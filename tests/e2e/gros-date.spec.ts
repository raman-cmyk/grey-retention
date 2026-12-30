import { createClient } from '@supabase/supabase-js'
import { expect, test } from '@playwright/test'
import { startChat } from './chats'
import { newOwner } from './new-owner'

test('GROS-SMART-008 the owner names a day of his brand in a chat and adds it to Holidays with one click', async ({
  page
}) => {
  test.setTimeout(90_000)
  const year = new Date().getUTCFullYear() + 1
  await newOwner(page, { prefix: 'gros-date', name: 'Juniper Lane' })
  await page.goto('/gros')
  await startChat(page, 'Our anniversary is 14 March, remember that')
  const chat = new URL(page.url()).searchParams.get('chat')!
  const service = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
  // The answer is written by the test: no live AI here.
  const written = await service
    .from('chat_messages')
    .update({
      body: JSON.stringify({
        format: 'gros-answer-v1',
        blocks: [{ type: 'text', text: 'Your anniversary is not saved yet.' }],
        source: 'Based on this conversation and your brand context.',
        event: {
          name: 'Brand anniversary',
          date: `${year}-03-14`,
          everyYear: true
        }
      })
    })
    .eq('conversation_id', chat)
    .eq('role', 'assistant')
    .select('tenant_id')
  expect(written.error).toBeNull()
  expect(written.data).toHaveLength(1)
  const days = async () => {
    const { data, error } = await service
      .from('holidays')
      .select('name,event_date,kind,repeats_annually')
      .eq('tenant_id', written.data![0]!.tenant_id)
    expect(error).toBeNull()
    return data
  }
  await page.reload()
  const add = page.getByRole('button', {
    name: 'Add to Holidays: Brand anniversary, 14 March, every year',
    exact: true
  })
  await expect(add).toBeVisible()
  // Offered is not saved.
  expect(await days()).toEqual([])
  await add.click()
  await expect(page.getByText('Added “Brand anniversary”.')).toBeVisible()
  const saved = [
    {
      name: 'Brand anniversary',
      event_date: `${year}-03-14`,
      kind: 'event',
      repeats_annually: true
    }
  ]
  expect(await days()).toEqual(saved)
  // A second click, also after a reload, never adds it twice.
  await page.reload()
  await add.click()
  await expect(
    page.getByText('“Brand anniversary” is already in your Holidays.')
  ).toBeVisible()
  expect(await days()).toEqual(saved)
  // It is on his page, where he can change or remove it.
  await page.goto('/settings/holidays')
  await expect(page.getByText('Brand anniversary').first()).toBeVisible()
})
