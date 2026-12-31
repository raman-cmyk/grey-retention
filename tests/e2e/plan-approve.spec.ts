import { createClient } from '@supabase/supabase-js'
import { expect, test } from '@playwright/test'
import { packQuestion } from '../../features/gros/message-context'
import { startChat } from './chats'
import { newOwner } from './new-owner'

test('PLAN-APPROVE-001 a month plan reaches the calendar only when the owner approves it', async ({
  page
}) => {
  test.setTimeout(120_000)
  await newOwner(page, {
    prefix: 'plan-approve',
    name: 'Juniper Lane'
  })
  const service = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
  const month = `${new Date().getUTCFullYear() + 1}-02`
  const planned = (title: string, day: string) => ({
    title,
    date: `${month}-${day}`,
    channel: 'email_text',
    goal: 'It teaches one useful thing.',
    reference: null
  })
  // The plans are written by the test: no live AI here.
  const planChat = async (words: string, plan: object, written?: string) => {
    await page.goto('/gros')
    await startChat(page, words)
    const chat = new URL(page.url()).searchParams.get('chat')!
    for (const [role, body] of [
      ['user', packQuestion(words, `Help me plan campaigns for ${month}.`)],
      [
        'assistant',
        JSON.stringify({
          format: 'gros-answer-v1',
          source: '',
          blocks: [{ type: 'text', text: 'Here is your February.' }],
          ...plan
        })
      ]
    ] as const) {
      const saved = await service
        .from('chat_messages')
        .update({ body, ...(written ? { created_at: written } : {}) })
        .eq('conversation_id', chat)
        .eq('role', role)
        .select('id')
      expect(saved.error).toBeNull()
      expect(saved.data).toHaveLength(1)
    }
  }
  // Two plans from before there was an approval, and a new one.
  await planChat(
    'Plan February, very first try',
    {
      campaignUi: {
        type: 'plan',
        title: 'February',
        campaigns: [planned('Oldest linen idea', '06')]
      }
    },
    '2026-12-28T10:00:00Z'
  )
  await planChat(
    'Plan February, first try',
    {
      campaignUi: {
        type: 'plan',
        title: 'February',
        campaigns: [planned('Old linen idea', '05')]
      }
    },
    '2026-12-29T10:00:00Z'
  )
  const shot = async (name: string) => {
    if (process.env.MODAL_SHOTS)
      await page.screenshot({ path: `${process.env.MODAL_SHOTS}/${name}.png` })
  }
  await page.goto(`/plan?month=${month}`)
  // Old plans on top of each other: only his press takes ideas away.
  await expect(page.getByText('Oldest linen idea').first()).toBeVisible()
  await shot('stacked')
  await page
    .getByRole('button', { name: 'Keep only the newest', exact: true })
    .click()
  await expect(page.getByText('Oldest linen idea')).toHaveCount(0)
  await expect(page.getByText('Old linen idea').first()).toBeVisible()
  await planChat('Plan February again', {
    proposed: true,
    campaignUi: {
      type: 'plan',
      title: 'February',
      campaigns: [
        planned('How to wash linen', '09'),
        planned('Fold it like a hotel', '18')
      ]
    }
  })
  await page.goto(`/plan?month=${month}`)
  await expect(page.getByText('Old linen idea').first()).toBeVisible()
  await expect(page.getByText('How to wash linen')).toHaveCount(0)
  await expect(
    page.getByText(/Your plan of 2 campaigns .* waits for your approval/)
  ).toBeVisible()
  await shot('waiting')
  await page.getByRole('button', { name: 'Open plan', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: /^Plan February/ })
  // CAMP-MONTH-001: the plan is a list beside the chat.
  const plan = dialog.getByRole('region', { name: 'Your plan', exact: true })
  await expect(plan.getByText('How to wash linen')).toBeVisible()
  const approve = plan.getByRole('button', {
    name: 'Approve plan',
    exact: true
  })
  // The button is in view as soon as the plan opens.
  await expect(approve).toBeInViewport({ ratio: 1 })
  await expect(plan.getByText(/Not on your calendar yet/)).toBeVisible()
  await shot('approve')
  // His own change is saved, and still waits.
  await plan
    .getByRole('button', { name: 'Change Fold it like a hotel' })
    .click()
  await plan.getByLabel('Email', { exact: true }).fill('Fold it in a minute')
  await shot('change')
  await plan.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(
    plan.getByRole('button', { name: 'Change Fold it in a minute' })
  ).toBeVisible()
  await approve.click()
  await expect(
    plan.getByRole('heading', { name: 'A design for each email' })
  ).toBeVisible()
  await shot('designs')

  await page.goto(`/plan?month=${month}`)
  await expect(page.getByText('How to wash linen').first()).toBeVisible()
  await expect(page.getByText('Fold it in a minute').first()).toBeVisible()
  await expect(page.getByText('Old linen idea')).toHaveCount(0)
  await expect(page.getByText(/waits for your approval/)).toHaveCount(0)
  await shot('calendar')
})
