import { test, expect } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'
import { login } from './accounts'
import { assetZip } from '../helpers/asset-zip'
import { fixtureGraphic } from '../../features/assets/fixture-adapters'
test('UC-01/02 private ZIP intake, replay, classification and owner correction persist', async ({
  page
}, info) => {
  const name = `synthetic-logo-${info.project.name}-${Date.now()}.png`,
    bytes = fixtureGraphic(
      info.project.name.startsWith('mobile') ? 42 : 41,
      name
    )
  const zip = assetZip([
    { name, bytes, deflate: true },
    { name: `alias-${name}`, bytes },
    {
      name: 'unsupported.svg',
      bytes: Buffer.from('<svg><script>hostile()</script></svg>')
    }
  ])
  await login(page)
  // UI-BRAND-4: the owner's own uploads open from Brand's Images part;
  // the old addresses open them too.
  await page.goto('/brand?tab=images')
  await page.getByRole('link', { name: 'Your own uploads' }).click()
  await expect(page).toHaveURL(/\/brand\/assets$/)
  await page.goto('/assets')
  await expect(page).toHaveURL(/\/brand\/assets$/)
  await expect(
    page
      .getByRole('navigation', { name: 'Filter files' })
      .getByRole('link', { name: 'All', exact: true })
  ).toHaveAttribute('aria-current', 'page')
  await page.getByLabel('Brand image files or one ZIP').setInputFiles({
    name: 'original-synthetic-kit.zip',
    mimeType: 'application/zip',
    buffer: zip
  })
  await page.getByRole('button', { name: 'Import private assets' }).click()
  await expect(
    page.getByText('1 added · 1 already saved · 1 failed.', { exact: true })
  ).toBeVisible()
  await page.getByLabel('Brand image files or one ZIP').setInputFiles({
    name: 'original-synthetic-kit.zip',
    mimeType: 'application/zip',
    buffer: zip
  })
  await page.getByRole('button', { name: 'Import private assets' }).click()
  await expect(
    page.getByText('0 added · 2 already saved · 1 failed.', { exact: true })
  ).toBeVisible()
  await page
    .getByRole('button', { name: 'Queue synthetic classification' })
    .click()
  await expect(
    page.getByText(
      'Fixture intent queued. Run queued setup jobs to process it.'
    )
  ).toBeVisible()
  await page.getByRole('button', { name: 'Run queued setup jobs' }).click()
  const card = page
    .getByRole('article')
    .filter({ has: page.getByRole('heading', { name, exact: true }) })
  await expect(
    card.getByText('Logo · v2 · Sample sort', { exact: true })
  ).toBeVisible()
  await expect(
    card.getByLabel(`Category for ${name}`, { exact: true })
  ).toBeHidden()
  await card
    .getByLabel(`Review classification for ${name}`, { exact: true })
    .click()
  await card
    .getByLabel(`Category for ${name}`, { exact: true })
    .selectOption('proof')
  await card
    .getByRole('button', { name: `Save owner correction: ${name}` })
    .click()
  await expect(
    card.getByText('Proof · v3 · Your correction', {
      exact: true
    })
  ).toBeVisible()
  await page.reload()
  await expect(
    card.getByText('Proof · v3 · Your correction', {
      exact: true
    })
  ).toBeVisible()
  const signedSrc = await card
    .getByRole('img', { name, exact: true })
    .getAttribute('src')
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth
    )
  ).toBe(true)
  await page.screenshot({
    path: `.audit/assets-${info.project.name}.png`,
    fullPage: true
  })
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!,
    accounts = JSON.parse(
      readFileSync('.audit/local-accounts.json', 'utf8')
    ) as Record<string, { email: string; password: string }>
  expect(['127.0.0.1', 'localhost']).toContain(new URL(url).hostname)
  const other = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false }
  })
  await other.auth.signInWithPassword(accounts.other!)
  const denied = await other.storage
    .from('brand-assets')
    .createSignedUrl(
      new URL(signedSrc!).pathname.split('/brand-assets/')[1]!,
      60
    )
  expect(denied.error).toBeTruthy()
  expect(denied.data).toBeNull()
  await page.context().clearCookies()
  await login(page, 'other')
  await page.goto('/brand/assets')
  await expect(page.getByRole('heading', { name, exact: true })).toHaveCount(0)
})

test('Brand Images opens Drive import and saves bulk uploads in the same gallery', async ({
  page
}, info) => {
  await login(page)
  await page.goto('/brand?tab=images')
  await page.getByRole('button', { name: 'Add images', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Add images', exact: true })
  await expect(modal.getByLabel('Google Drive folder link')).toBeVisible()
  await modal
    .getByLabel('Google Drive folder link')
    .fill('https://example.com/not-drive')
  await modal
    .getByRole('button', { name: 'Preview images', exact: true })
    .click()
  await expect(modal.getByRole('alert')).toHaveText(
    'Paste a Google Drive folder link.'
  )
  await modal.getByRole('button', { name: 'Upload files', exact: true }).click()
  const name = `synthetic-detail-${info.project.name}-${Date.now()}.png`
  await modal.getByLabel('Choose images or a ZIP').setInputFiles({
    name,
    mimeType: 'image/png',
    buffer: fixtureGraphic(74, name)
  })
  await modal
    .getByRole('button', { name: 'Upload images', exact: true })
    .click()
  await expect(
    modal.getByText('1 added · 0 already saved · 0 failed.', { exact: true })
  ).toBeVisible()
  await modal.getByRole('button', { name: 'Done', exact: true }).click()
  const gallery = page.getByRole('region', { name: 'Your images', exact: true })
  await expect(gallery.getByRole('img', { name, exact: true })).toBeVisible()
  await page.reload()
  await expect(gallery.getByRole('img', { name, exact: true })).toBeVisible()
})
