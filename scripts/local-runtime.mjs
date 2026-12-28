import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

export function localStatus() {
  const raw = JSON.parse(
    execFileSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    })
  )
  const status = raw.API_URL ? raw : (raw.data ?? raw.payload ?? raw)
  const url = status.API_URL ?? status.api_url
  if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname))
    throw new Error(
      'Only a running loopback Supabase instance is supported; live fixtures are forbidden.'
    )
  return {
    url,
    anon: status.ANON_KEY ?? status.anon_key,
    service: status.SERVICE_ROLE_KEY ?? status.service_role_key
  }
}
export async function prepareAccounts() {
  const status = localStatus()
  if (!status.anon || !status.service)
    throw new Error('Local Supabase keys unavailable.')
  const admin = createClient(status.url, status.service, {
    auth: { autoRefreshToken: false, persistSession: false }
  })
  const fixtures = [
    [
      'owner',
      '00000000-0000-4000-8000-000000000001',
      'owner@grey-retention.test'
    ],
    [
      'admin',
      '00000000-0000-4000-8000-000000000002',
      'admin@grey-retention.test'
    ],
    [
      'designer',
      '00000000-0000-4000-8000-000000000003',
      'designer@grey-retention.test'
    ],
    [
      'other',
      '00000000-0000-4000-8000-000000000004',
      'other-owner@grey-retention.test'
    ],
    [
      'staff',
      '00000000-0000-4000-8000-000000000005',
      'staff@grey-retention.test'
    ]
  ]
  const accounts = {}
  for (const [role, id, email] of fixtures) {
    const password = randomBytes(24).toString('base64url')
    const { error } = await admin.auth.admin.updateUserById(id, {
      password,
      email_confirm: true
    })
    if (error)
      throw new Error(
        `Local synthetic account setup failed for ${role}. Reset the disposable local database.`
      )
    accounts[role] = { email, password }
  }
  mkdirSync('.audit', { recursive: true })
  writeFileSync('.audit/local-accounts.json', JSON.stringify(accounts), {
    mode: 0o600
  })
  const cronSecret = randomBytes(32).toString('hex')
  writeFileSync('.audit/local-cron-secret.txt', cronSecret, { mode: 0o600 })
  return { ...status, accounts, cronSecret }
}
export function localEnvironment(status) {
  return {
    ...process.env,
    AUTH_MODE: 'supabase',
    ADAPTER_MODE: 'fake',
    // Local runs and browser journeys never call Klaviyo, whatever a local
    // env file says (KLV-001).
    KLAVIYO_MODE: 'fake',
    SITE_READER_MODE: 'sample',
    // SHOPIFY-ACCESS: a made-up store; no real Shopify store is called.
    SHOPIFY_MODE: 'sample',
    SHOPIFY_SIGN_IN: 'off',
    // Local runs and browser journeys never call a live AI model (the sweep
    // would tag competitor emails with it), whatever a local env file says.
    AI_DEFAULT_PROVIDER: 'fake',
    // Local runs and browser journeys buy credits with a sample payment and
    // never open Stripe, whatever a local env file says (GROS-CREDITS-001).
    PAYMENTS_MODE: 'fake',
    NEXT_PUBLIC_APP_URL: 'http://127.0.0.1:3100',
    NEXT_PUBLIC_SUPABASE_URL: status.url,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: status.anon,
    SUPABASE_SERVICE_ROLE_KEY: status.service,
    GREY_LOCAL_E2E: '1',
    // DES-ENGINE-002b2: Copy copies the chosen design in local fake mode
    // (the copying job runs only when a journey or a developer runs it).
    DESIGN_LIBRARY_COPY: 'on',
    // DES-ENGINE-003: "Add your own email" in local fake mode (the
    // measuring job runs only when a journey or a developer runs it).
    DESIGN_UPLOAD_COPY: 'on',
    // DES-ENGINE-004b: Scratch picks from the block library in local fake
    // mode (the copying job runs only when a journey or a developer runs it).
    DESIGN_LIBRARY_SCRATCH: 'on',
    // FLOW-102: Build on the Flows page in local fake mode (it only makes
    // design tasks; nothing is sent to Klaviyo or a paid model).
    JOURNEY_BUILD: 'on',
    // FLOW-103: the Save in Klaviyo button shows locally; with fake
    // providers and the write lock on it only ever answers in words.
    JOURNEY_SAVE: 'on',
    JOURNEY_TURN_ON: 'on',
    CRON_SECRET: status.cronSecret
  }
}
export function accounts() {
  return JSON.parse(readFileSync('.audit/local-accounts.json', 'utf8'))
}
