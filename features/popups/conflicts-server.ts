import 'server-only'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { createImageFetcher } from '@/features/inbox/image-fetch'
import { siteFetchOptions } from '@/features/onboarding/site/fetch'
import { bareDomain, homeUrl } from '@/features/onboarding/site/fetch-hosts'
import { hostOf } from '@/features/onboarding/suggested-competitors'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import { liveKlaviyoClient, type Db } from './lists'
import { popupProviders, type PopupConflictReport } from './conflicts'

export const conflictTimeoutMs = 6_000
const formsPath =
  '/api/forms?filter=equals(status,%22live%22)&fields[form]=name,status&page[size]=100'
const formPage = z.object({
  data: z.array(
    z.object({
      type: z.literal('form'),
      id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
      attributes: z.object({
        name: z.string().max(1000),
        status: z.enum(['live', 'draft'])
      })
    })
  ),
  links: z.object({ next: z.string().nullish() }).nullish()
})

// A hard wall-clock bound also covers DNS and a stalled dependency. Underlying
// network calls retain their own abort, public-host and response-size guards.
async function bounded<T>(work: Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      work,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), conflictTimeoutMs)
      })
    ])
  } finally {
    clearTimeout(timer)
  }
}

export async function liveForms(
  client: KlaviyoClient,
  ownFormId: string | null
) {
  const forms: PopupConflictReport['forms'] = []
  let next: string | null = formsPath
  for (let page = 0; next && page < 3; page++) {
    const raw =
      page === 0
        ? await client.get(next, 'forms:read')
        : await client.next(next, 'forms:read')
    const answer = formPage.parse(raw)
    for (const form of answer.data) {
      if (
        form.attributes.status === 'live' &&
        form.id !== ownFormId &&
        !forms.some((f) => f.id === form.id)
      )
        forms.push({ id: form.id, name: form.attributes.name.slice(0, 120) })
    }
    next = answer.links?.next ?? null
  }
  return {
    forms,
    issue: next ? 'Only part of the Klaviyo forms list could be checked.' : null
  }
}

async function readForms(db: Db, tenant: string, ownFormId: string | null) {
  try {
    const live = await liveKlaviyoClient(db, tenant, process.env, 4_000)
    if ('error' in live)
      return {
        forms: [],
        issue: `Klaviyo forms were not checked. ${live.error}`
      }
    return await liveForms(live.client, ownFormId)
  } catch (error) {
    return {
      forms: [],
      issue:
        error instanceof KlaviyoError && error.kind === 'missing_scope'
          ? 'Klaviyo forms were not checked: the key needs Forms read access.'
          : 'Klaviyo forms could not be checked. Review them in Klaviyo.'
    }
  }
}

async function readSite(domain: string) {
  try {
    const site = bareDomain(domain)
    const url = homeUrl(site)
    if (!url)
      return { providers: [], issue: 'Your website address is missing.' }
    const got = await createImageFetcher(siteFetchOptions(site)).fetch(url, {
      maxBytes: 1_500_000,
      timeoutMs: 4_000
    })
    if (!got.ok)
      return {
        providers: [],
        issue: 'Your homepage could not be checked for popup scripts.'
      }
    return {
      providers: popupProviders(
        new TextDecoder().decode(got.bytes),
        got.url ?? url
      ),
      issue: null
    }
  } catch {
    return {
      providers: [],
      issue: 'Your homepage could not be checked for popup scripts.'
    }
  }
}

export async function checkPopupConflicts(
  db: Db,
  tenant: string,
  domain: string,
  ownFormId: string | null
): Promise<PopupConflictReport> {
  domain = bareDomain(hostOf(domain))
  const [forms, site] = await Promise.all([
    bounded(readForms(db, tenant, ownFormId), {
      forms: [],
      issue: 'Klaviyo forms check timed out. Review them in Klaviyo.'
    }),
    bounded(readSite(domain), {
      providers: [],
      issue: 'The website check timed out. Check the store directly.'
    })
  ])
  const issues = [forms.issue, site.issue].filter((s): s is string => !!s)
  const found = {
    forms: forms.forms.sort((a, b) => a.id.localeCompare(b.id)),
    providers: site.providers,
    issues
  }
  return {
    ...found,
    checkedAt: new Date().toISOString(),
    // Bind acknowledgement to this workspace, website and exact findings.
    reviewKey: createHash('sha256')
      .update(JSON.stringify([tenant, domain, ownFormId, found]))
      .digest('hex'),
    needsReview: !!(
      found.forms.length ||
      found.providers.length ||
      issues.length
    )
  }
}
