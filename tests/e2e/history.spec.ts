import { test, expect } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { startChat } from './chats'
import { newOwner } from './new-owner'

test('UC-11 paged GROS history retains old and newest messages after refresh', async ({
  page
}, info) => {
  test.setTimeout(180_000)
  const db = await newOwner(page, {
    prefix: 'history',
    name: 'History test studio'
  })
  await page.goto('/gros')
  const title = `Synthetic paged history ${info.project.name}`
  await startChat(page, title)
  // The starter of a private chat can share it (it asks first).
  await expect(
    page.getByRole('button', { name: 'Share chat', exact: true })
  ).toBeVisible()
  // Pagination exercises saved history. Seed the disposable local fixture
  // instead of issuing 51 metered turns through the six-per-minute limit.
  const chat = new URL(page.url()).searchParams.get('chat')!
  const conversation = await db
    .from('conversations')
    .select('tenant_id,creator_id')
    .eq('id', chat)
    .single()
  expect(conversation.error).toBeNull()
  const service = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
  const messages = Array.from({ length: 51 }, (_, n) =>
    (['user', 'assistant'] as const).map((role) => ({
      tenant_id: conversation.data!.tenant_id,
      conversation_id: chat,
      actor_id: conversation.data!.creator_id,
      role,
      synthetic: true,
      body:
        role === 'user'
          ? `Original history question ${info.project.name} ${n}`
          : `Original saved history reply ${n}`
    }))
  ).flat()
  expect(
    (await service.from('chat_messages').insert(messages)).error
  ).toBeNull()
  await page.reload()
  await expect(
    page.getByText(`Original history question ${info.project.name} 0`, {
      exact: true
    })
  ).toHaveCount(0)
  // The chat opens at its newest message once it is ready. A press before that
  // makes the list jump, and the click lands beside the link.
  await expect(
    page.getByText('Original saved history reply 50', { exact: true })
  ).toBeInViewport()
  await page
    .getByRole('link', { name: 'Show earlier messages', exact: true })
    .click()
  await expect(
    page.getByText(`Original history question ${info.project.name} 0`, {
      exact: true
    })
  ).toBeVisible()
  await expect(
    page.getByText(`Original history question ${info.project.name} 50`, {
      exact: true
    })
  ).toHaveCount(0)
  await page
    .getByRole('link', { name: 'Show latest messages', exact: true })
    .click()
  await expect(
    page.getByText(`Original history question ${info.project.name} 50`, {
      exact: true
    })
  ).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true)
})
