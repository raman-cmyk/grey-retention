import { expect, type Page } from '@playwright/test'
import type { SupabaseClient } from '@supabase/supabase-js'

/** A made-up email design as a picture file, unique to this run. */
export async function emailPicture(page: Page, name: string, html: string) {
  const sheet = await page.context().newPage()
  await sheet.setViewportSize({ width: 600, height: 900 })
  await sheet.setContent(html)
  const buffer = await sheet.screenshot({ type: 'jpeg', quality: 85 })
  await sheet.close()
  return { name, mimeType: 'image/jpeg', buffer }
}

/**
 * Labels one uploaded library email the way the catalog worker does, with
 * fixed answers: the fake AI does not label anything. The worker itself must
 * not run in the same test, so block the page's `wake` request.
 */
export async function labelUpload(
  service: SupabaseClient,
  file: { name: string; buffer: Buffer },
  labels: Record<string, unknown>
) {
  const row = await service
    .from('admin_email_catalog')
    .select('id')
    .eq('source_data->>name', file.name)
    .single()
  expect(row.error).toBeNull()
  const id = row.data!.id as string
  const preview = `previews/${id}.jpg`
  const stored = await service.storage
    .from('admin-email-library')
    .upload(preview, file.buffer, { contentType: 'image/jpeg', upsert: true })
  expect(stored.error).toBeNull()
  const claimed = await service.rpc('claim_platform_job', {
    kinds: ['admin.email_catalog'],
    subject: id
  })
  expect(claimed.error).toBeNull()
  const job = claimed.data[0] as { id: string; lease_token: string }
  const done = await service.rpc('finish_admin_email_catalog', {
    job: job.id,
    lease: job.lease_token,
    result_labels: labels,
    preview,
    outcome: {}
  })
  expect(done.error).toBeNull()
  return id
}

/**
 * Lets the admin's upload work on the local dev server, which calls itself
 * `localhost` while the browser uses 127.0.0.1, so the route's same-origin
 * check would refuse it. Also keeps the labelling worker off.
 */
export const localUploads = (page: Page) =>
  page.route(/feature=email-library/, async (route) => {
    const request = route.request()
    if (request.method() !== 'POST') return route.fallback()
    if (request.postData() === '{"wake":true}')
      return route.fulfill({ json: { started: true } })
    const origin = `http://localhost:${new URL(request.url()).port}`
    const response = await route.fetch({
      headers: { ...(await request.allHeaders()), origin }
    })
    return route.fulfill({ response })
  })
