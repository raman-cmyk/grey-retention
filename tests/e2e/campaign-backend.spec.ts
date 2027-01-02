import { test, expect } from '@playwright/test'
import { newOwner } from './new-owner'

test('campaign setup survives reload and owner modes use revision checks', async ({
  page,
  baseURL
}) => {
  await newOwner(page, {
    prefix: 'campaign-backend',
    name: 'Campaign backend studio'
  })
  await page.goto('/plan')
  const origin = new URL(baseURL!).origin
  const call = async (path: string, data: unknown) =>
    page.request.post(path, { headers: { origin }, data })
  const input = {
    mode: 'single',
    title: 'Saved product launch',
    brief: 'Introduce our selected products.',
    date: '2099-04-03',
    time: '10:00',
    channel: 'email_design',
    playbook: null,
    intensity: 'balanced',
    productIds: [],
    audience: '',
    offerCode: null,
    reference: null,
    references: {},
    skipped: []
  }
  const request = crypto.randomUUID()
  const saved = await call('/api/v1/campaign-setups', {
    op: 'save',
    request,
    id: null,
    revision: 0,
    input
  })
  expect(saved.ok()).toBe(true)
  const { setup } = await saved.json()
  expect(setup).toMatchObject({ revision: 1, state: 'draft', input })
  const retry = await call('/api/v1/campaign-setups', {
    op: 'save',
    request,
    id: null,
    revision: 0,
    input
  })
  expect((await retry.json()).setup.id).toBe(setup.id)
  await page.goto(`/plan?mode=single&setup=${setup.id}`)
  await expect(
    page.getByRole('dialog', { name: 'Send an email' })
  ).toBeVisible()
  await page.reload()
  const resumed = await call('/api/v1/campaign-setups', {
    op: 'read',
    id: setup.id
  })
  expect((await resumed.json()).setup).toMatchObject({ id: setup.id, input })
  await page.getByRole('button', { name: 'Close campaign planner' }).click()
  const updated = await call('/api/v1/campaign-setups', {
    op: 'save',
    request,
    id: setup.id,
    revision: 1,
    input: { ...input, title: 'Reviewed product launch' }
  })
  expect((await updated.json()).setup.revision).toBe(2)
  const stale = await call('/api/v1/campaign-setups', {
    op: 'archive',
    id: setup.id,
    revision: 1
  })
  expect(stale.status()).toBe(409)
  const forged = await call('/api/v1/campaign-setups', {
    op: 'read',
    id: setup.id,
    tenant: '00000000-0000-4000-8000-000000000101'
  })
  expect(forged.status()).toBe(400)
  const csrf = await page.request.post('/api/v1/campaign-delivery', {
    headers: { origin: 'https://other.test' },
    data: { op: 'mode' }
  })
  expect(csrf.status()).toBe(403)
  await page.getByRole('button', { name: 'Autopilot', exact: true }).click()
  // The window explains the mode and saves nothing by itself (AUTO-WIN-001).
  const autopilot = page.getByRole('dialog', { name: 'Autopilot' })
  await expect(
    autopilot.getByRole('button', { name: 'Turn on Autopilot' })
  ).toBeInViewport({ ratio: 1 })
  await expect(autopilot.getByRole('button', { name: 'Close' })).toBeInViewport(
    { ratio: 1 }
  )
  const manual = await call('/api/v1/campaign-delivery', { op: 'mode' })
  expect((await manual.json()).mode).toMatchObject({
    mode: 'manual',
    revision: 0
  })
  await autopilot.getByRole('button', { name: 'Stay on Manual' }).click()
  await expect(autopilot).toBeHidden()
  await expect(
    page.getByRole('button', { name: 'Autopilot', exact: true })
  ).toBeFocused()
  // Paused is no longer a choice (CAMP-MOVE-001).
  const pause = await call('/api/v1/campaign-delivery', {
    op: 'setMode',
    mode: 'paused',
    revision: 0,
    confirmed: true
  })
  expect(pause.status()).toBe(400)
  const chosen = await call('/api/v1/campaign-delivery', {
    op: 'setMode',
    mode: 'manual',
    revision: 0,
    confirmed: true
  })
  expect((await chosen.json()).mode).toMatchObject({
    mode: 'manual',
    revision: 1
  })
  const staleMode = await call('/api/v1/campaign-delivery', {
    op: 'setMode',
    mode: 'autopilot',
    revision: 0,
    confirmed: true
  })
  expect(staleMode.status()).toBe(400)
  await page.reload()
  const modes = page.getByRole('group', { name: 'Mode', exact: true })
  await expect(
    modes.getByRole('button', { name: 'Manual', exact: true })
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(modes.getByRole('button')).toHaveCount(2)
  // Turned on in its window, Autopilot goes on in the GROS chat on Home.
  await modes.getByRole('button', { name: 'Autopilot', exact: true }).click()
  await autopilot.getByRole('button', { name: 'Turn on Autopilot' }).click()
  await expect(page).toHaveURL(/\/home$/)
  await expect(page.getByRole('group', { name: 'Autopilot' })).toContainText(
    'Autopilot is on'
  )
  await page.goto('/plan')
  await expect(
    modes.getByRole('button', { name: 'Autopilot', exact: true })
  ).toHaveAttribute('aria-pressed', 'true')
  await modes.getByRole('button', { name: 'Manual', exact: true }).click()
  const manualWindow = page.getByRole('dialog', { name: 'Manual' })
  await expect(manualWindow).toContainText(
    'Already scheduled campaigns stay scheduled'
  )
  await manualWindow.getByRole('button', { name: 'Switch to Manual' }).click()
  await expect(manualWindow).toBeHidden()
  await expect(
    modes.getByRole('button', { name: 'Manual', exact: true })
  ).toBeFocused()
  await expect(
    modes.getByRole('button', { name: 'Manual', exact: true })
  ).toHaveAttribute('aria-pressed', 'true')
})
