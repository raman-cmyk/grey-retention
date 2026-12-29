import { randomBytes } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { expect, type Page } from '@playwright/test'

/** The setup pages by their one title, and the short ways through them. */
export const setupTitle = (page: Page, name: string) =>
  page.getByRole('heading', { level: 1, name, exact: true })

/** A made-up key in the private key's format: sample mode checks only that. */
export const sampleKey = () =>
  `pk_${randomBytes(24).toString('base64url').replace(/[-_]/g, 'x').slice(0, 30)}`

export async function connectKlaviyo(page: Page) {
  await page.getByLabel('Private API key').fill(sampleKey())
  await page.getByRole('button', { name: 'Connect Klaviyo' }).click()
  await expect(
    page.getByRole('link', { name: 'Read my store', exact: true })
  ).toBeVisible()
}

/** Customers to Growth: the pages that need no read of the store. */
export async function confirmBrandPages(
  page: Page,
  { each = async () => {} }: { each?: (name: string) => Promise<void> } = {}
) {
  await expect(setupTitle(page, 'Who buys from you')).toBeVisible()
  await each('customers')
  await page.getByRole('button', { name: 'Looks right' }).click()
  await expect(setupTitle(page, 'Why people buy')).toBeVisible()
  await each('angles')
  await page.getByRole('button', { name: 'Skip for now' }).click()
  await expect(setupTitle(page, 'How you sound')).toBeVisible()
  await each('words')
  await page.getByRole('button', { name: 'Looks right' }).click()
  await expect(setupTitle(page, 'Where is your brand going?')).toBeVisible()
  await each('growth')
  await page.getByRole('button', { name: 'Set my direction' }).click()
  await expect(setupTitle(page, 'What can GROS offer?')).toBeVisible()
  await each('offers')
}

export async function noOffers(page: Page) {
  await page.getByLabel('Percent off', { exact: true }).fill('0')
  await page
    .getByRole('combobox', { name: 'New visitor gets' })
    .selectOption({ label: 'No offer' })
  await page.getByRole('button', { name: 'Confirm offers' }).click()
  await expect(setupTitle(page, 'Your rivals')).toBeVisible()
}

/**
 * Two products read from the store, one sold out: a sample Klaviyo has none
 * for a real brand, so they are written on the disposable local database.
 */
export async function seedProducts(db: SupabaseClient) {
  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
  const run = await db
    .from('job_runs')
    .select('id,tenant_id')
    .eq('kind', 'brand.read_site')
    .limit(1)
    .single()
  expect(run.error).toBeNull()
  const { id, tenant_id } = run.data!
  const product = (title: string, stock: number, rank: number) => ({
    tenant_id,
    title,
    url: `https://setup-store.example/${rank}`,
    price_minor: 4900,
    stock,
    stock_observed_at: new Date().toISOString(),
    source: 'klaviyo',
    external_id: `item-${rank}`,
    catalog_run_id: id,
    image_url: `https://setup-store.example/${rank}.jpg`,
    bestseller_rank: rank
  })
  const saved = await admin
    .from('products')
    .insert([product('Oak tray', 12, 1), product('Linen throw', 0, 2)])
  expect(saved.error).toBeNull()
  const status = await admin.from('catalog_status').insert({
    tenant_id,
    run_id: id,
    state: 'ready',
    source: 'api',
    products: 2,
    featurable: 2,
    live: true
  })
  expect(status.error).toBeNull()
}
