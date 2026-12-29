import { createClient } from '@supabase/supabase-js'
import { expect, test } from '@playwright/test'
import { startChat } from './chats'
import { newOwner } from './new-owner'

test('GROS-SMART-002 the owner names a discount code in a chat and saves it with one click', async ({
  page
}) => {
  test.setTimeout(90_000)
  const said = 'I made code JUNIPER15, 15% off with no end date'
  await newOwner(page, { prefix: 'gros-code', name: 'Juniper Lane' })
  await page.goto('/gros')
  await startChat(page, said)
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
        blocks: [{ type: 'text', text: 'JUNIPER15 is not saved yet.' }],
        source: 'Based on this conversation and your brand context.',
        code: { code: 'JUNIPER15', percent: 15, expires: null }
      })
    })
    .eq('conversation_id', chat)
    .eq('role', 'assistant')
    .select('tenant_id')
  expect(written.error).toBeNull()
  expect(written.data).toHaveLength(1)
  const codes = async () => {
    const { data, error } = await service
      .from('discount_codes')
      .select('code,percent,expires_at,status')
      .eq('tenant_id', written.data![0]!.tenant_id)
    expect(error).toBeNull()
    return data
  }
  await page.reload()
  const save = page.getByRole('button', {
    name: 'Save JUNIPER15: 15% off, no end date',
    exact: true
  })
  await expect(save).toBeVisible()
  // Offered is not saved.
  expect(await codes()).toEqual([])
  await save.click()
  await expect(page.getByText(/^Added JUNIPER15\./)).toBeVisible()
  const saved = [
    { code: 'JUNIPER15', percent: 15, expires_at: null, status: 'active' }
  ]
  expect(await codes()).toEqual(saved)
  // A second click, also after a reload, never saves it twice.
  await page.reload()
  await save.click()
  await expect(
    page.getByText('JUNIPER15 is already in your list.')
  ).toBeVisible()
  expect(await codes()).toEqual(saved)
  // It is in his list, where he can remove it.
  await page.goto('/settings?section=campaigns')
  await expect(
    page.getByRole('button', { name: 'Remove: JUNIPER15', exact: true })
  ).toBeVisible()
})
