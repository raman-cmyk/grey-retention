import { createClient } from '@supabase/supabase-js'
import { expect, test } from '@playwright/test'
import { ask, startChat } from './chats'
import { newOwner } from './new-owner'

test('CHAT-ROOM-001 Ask GROS shows an email, a plan and saved work left of a phone-width chat', async ({
  page
}) => {
  test.setTimeout(120_000)
  await newOwner(page, { prefix: 'gros-beside', name: 'Juniper Lane' })
  const service = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
  const shot = async (name: string) => {
    if (process.env.MODAL_SHOTS)
      await page.screenshot({ path: `${process.env.MODAL_SHOTS}/${name}.png` })
  }
  await page.setViewportSize({ width: 1470, height: 775 })
  await page.goto('/gros')
  await startChat(page, 'Write a linen care email')
  const chat = new URL(page.url()).searchParams.get('chat')!
  // The answers are written by the test: no live AI here.
  const answer = async (extra: object) => {
    const last = await service
      .from('chat_messages')
      .select('id, tenant_id, evidence')
      .eq('conversation_id', chat)
      .eq('role', 'assistant')
      .order('message_index', { ascending: false })
      .limit(1)
      .single()
    expect(last.error).toBeNull()
    const saved = await service
      .from('chat_messages')
      .update({
        body: JSON.stringify({
          format: 'gros-answer-v1',
          source: '',
          blocks: [{ type: 'text', text: 'Here it is.' }],
          ...extra
        })
      })
      .eq('id', last.data!.id)
    expect(saved.error).toBeNull()
    return last.data!
  }
  await answer({
    draft: {
      title: 'Linen care',
      subject: 'Wash it cold',
      preview: 'Three small habits',
      body: 'Linen likes **cold water**.\n\n- Wash it cold\n- Dry it flat\n- Skip the softener'
    }
  })
  await page.reload()
  const work = page.getByRole('region', { name: 'Your work', exact: true })
  await expect(work.getByText('Wash it cold').first()).toBeVisible()
  const bar = page.getByLabel('Your question', { exact: true })
  await expect(bar).toBeInViewport({ ratio: 1 })
  const left = (await work.boundingBox())!
  const right = (await page
    .getByRole('region', { name: 'Write a linen care email' })
    .boundingBox())!
  expect(right.width).toBe(390)
  expect(left.x + left.width).toBeLessThan(right.x)
  await shot('ask-email')

  // Closed, the chat has the whole width; its line opens the email again.
  await work.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(work).toHaveCount(0)
  await shot('ask-closed')
  await page.getByRole('button', { name: /Linen care/ }).click()
  await expect(work).toBeVisible()

  // A newer thing takes its place by itself.
  await ask(page, { question: 'Plan two emails around it' })
  const planned = (title: string, day: string) => ({
    title,
    date: `${new Date().getUTCFullYear() + 1}-02-${day}`,
    channel: 'email_text',
    goal: 'It teaches one useful thing.',
    reference: null
  })
  await answer({
    proposed: true,
    campaignUi: {
      type: 'plan',
      title: 'Two linen emails',
      campaigns: [
        planned('How to wash linen', '09'),
        planned('Fold it like a hotel', '18')
      ]
    }
  })
  await page.reload()
  await expect(work.getByText('How to wash linen')).toBeVisible()
  await expect(work.getByRole('button', { name: 'Approve plan' })).toBeVisible()
  await shot('ask-plan')
  await page.getByRole('button', { name: /Linen care/ }).click()
  await expect(work.getByText('Dry it flat')).toBeVisible()

  // Saved work opens there too, with its own Edit.
  const turn = await service
    .from('gros_turns')
    .select('id, tenant_id, actor_id')
    .eq('conversation_id', chat)
    .limit(1)
    .single()
  expect(turn.error).toBeNull()
  const saved = await service
    .from('gros_work_items')
    .insert({
      tenant_id: turn.data!.tenant_id,
      conversation_id: chat,
      source_turn: turn.data!.id,
      actor_id: turn.data!.actor_id,
      proposal: {
        kind: 'email',
        title: 'Linen guide',
        summary: 'A short guide.',
        content: 'Subject: Wash it cold\n\nLinen likes cold water.',
        steps: []
      }
    })
    .select('id')
    .single()
  expect(saved.error).toBeNull()
  await ask(page, { question: 'Save it' })
  await answer({
    artifacts: [{ id: saved.data!.id, kind: 'email', title: 'Linen guide' }]
  })
  await page.reload()
  await expect(
    work.getByRole('button', { name: 'Edit saved content' })
  ).toBeVisible()
  await expect(
    work.getByRole('link', { name: 'Open full page' })
  ).toHaveAttribute('href', `/gros/work/${saved.data!.id}`)
  await shot('ask-saved')

  // The same on Home, where the dashboard stays below.
  await page.goto(`/home?chat=${chat}`)
  await expect(work.getByText('Linen guide')).toBeVisible()
  await bar.scrollIntoViewIfNeeded()
  await shot('ask-home')
  await page.setViewportSize({ width: 1280, height: 620 })
  await page.goto(`/gros?chat=${chat}`)
  await page.getByRole('button', { name: /Two linen emails/ }).click()
  await expect(work.getByText('How to wash linen')).toBeVisible()
  await expect(bar).toBeInViewport({ ratio: 1 })
  await shot('ask-small')
})
