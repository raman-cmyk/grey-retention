import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { expect, test } from '@playwright/test'
import type { Database } from '@/lib/supabase/database.types'
import { storedRefusal } from '@/features/klaviyo/results/never-overwrite'
import { newOwner } from './new-owner'

test('the retired Results page opens Campaigns without a Results menu item', async ({
  page
}) => {
  await newOwner(page, { prefix: 'results', name: 'Results studio' })
  for (const path of ['/results', '/reports']) {
    await page.goto(path)
    await expect(page).toHaveURL(/\/plan$/)
    const menu = page.getByRole('navigation', { name: 'Main' })
    await expect(
      menu.getByRole('link', { name: 'Campaigns', exact: true })
    ).toHaveAttribute('aria-current', 'page')
    await expect(
      menu.getByRole('link', { name: 'Results', exact: true })
    ).toHaveCount(0)
  }
})

test.describe('PICK-99: never overwrite (the stored state)', () => {
  test('the push guard’s query runs against the local database', async ({
    browserName
  }, info) => {
    void browserName
    test.skip(
      info.project.name !== 'desktop-chromium',
      'one database check is enough'
    )
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
    if (
      process.env.GREY_LOCAL_E2E !== '1' ||
      !['localhost', '127.0.0.1'].includes(new URL(url).hostname)
    )
      throw new Error('Disposable local database required.')
    const db = createClient<Database>(
      url,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } }
    )
    // Its embed (`email_builds!inner`) and filters as PostgREST serves
    // them: an email with no draft read yet is no refusal, and no error.
    expect(
      await storedRefusal(
        db,
        '00000000-0000-4000-8000-000000000101',
        randomUUID()
      )
    ).toBeNull()
  })
})
