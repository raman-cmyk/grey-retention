import 'server-only'
import { randomUUID } from 'node:crypto'
import type { KlaviyoClient } from '@/lib/providers/klaviyo/client'
import { KlaviyoError } from '@/lib/providers/klaviyo/client'
import {
  createKlaviyoSmsDraft,
  findKlaviyoSmsDraft,
  verifySmsSegment
} from '@/lib/providers/klaviyo/sms-campaign-draft'
import { readSmsReadiness } from '@/lib/providers/klaviyo/sms-readiness'
import { draftCreationEnabled } from '@/features/gros/work-worker'
import { readSmsDraft, SmsDraftFailure } from './sms-drafts'
import type { SetupDb } from './setup-store'

type SmsExportRequest = {
  op: 'exportSms' | 'checkSmsExport'
  id: string
  revision: number
}

type Claim = {
  t: string
  actor: string
  target: string
  expected: number
  attempt: string
}
type Rpc = (
  name:
    'begin_campaign_sms_klaviyo_draft' | 'finish_campaign_sms_klaviyo_draft',
  args: Claim & { remote?: string | null }
) => PromiseLike<{ data: boolean | null; error: { code?: string } | null }>

export async function exportSmsDraft(
  db: SetupDb,
  tenant: string,
  actor: string,
  request: SmsExportRequest,
  dependencies: {
    service: () => SetupDb | null
    client: () => Promise<KlaviyoClient | null>
  }
) {
  const read = () => readSmsDraft(db, tenant, actor, request.id)
  const row = await read()
  if (row.revision !== request.revision)
    throw new SmsDraftFailure('This SMS draft changed. Reopen it.', 409)
  if (row.klaviyo_campaign_id) return row
  if (!row.segment_id || !row.body.trim() || /\{[%{]/u.test(row.body))
    throw new SmsDraftFailure(
      'Save plain-text SMS copy and a Klaviyo segment first.',
      400
    )
  const client = await dependencies.client()
  const service = dependencies.service()
  if (!client || !service)
    throw new SmsDraftFailure('Connect Klaviyo to continue.')
  const rpc = service.rpc.bind(service) as unknown as Rpc
  const draft = {
    id: row.id,
    revision: row.revision,
    title: row.title,
    body: row.body,
    audience: row.segment_id
  }
  const claim = {
    t: tenant,
    actor,
    target: row.id,
    expected: row.revision,
    attempt: row.klaviyo_draft_attempt ?? randomUUID()
  }
  const finish = async (remote: string | null) => {
    const saved = await rpc('finish_campaign_sms_klaviyo_draft', {
      ...claim,
      remote
    })
    if (saved.error || !saved.data)
      throw new SmsDraftFailure('Klaviyo receipt needs a status check.', 409)
    return read()
  }
  if (row.klaviyo_draft_attempt) {
    const found = await findKlaviyoSmsDraft(client, draft)
    return found ? finish(found) : row
  }
  if (request.op === 'checkSmsExport') return row
  if (!draftCreationEnabled())
    throw new SmsDraftFailure('Klaviyo draft creation is disabled.', 409)
  const [sender, activeSegment] = await Promise.all([
    readSmsReadiness(client),
    verifySmsSegment(client, row.segment_id).catch(() => false)
  ])
  if (!sender.complete || !sender.configured)
    throw new SmsDraftFailure(
      sender.reason ?? 'Verify the brand’s SMS senders in Klaviyo.',
      409
    )
  if (!activeSegment)
    throw new SmsDraftFailure(
      'Choose an active Klaviyo segment that requires SMS marketing consent.',
      409
    )

  const begun = await rpc('begin_campaign_sms_klaviyo_draft', claim)
  if (begun.error)
    throw new SmsDraftFailure('The SMS draft could not be reserved.', 409)
  // Another request started it, or the saved revision changed during preflight.
  if (!begun.data) {
    const current = await read()
    if (current.revision !== row.revision)
      throw new SmsDraftFailure('This SMS draft changed. Reopen it.', 409)
    return current
  }

  let remote: string
  try {
    remote = await createKlaviyoSmsDraft(client, draft)
  } catch (error) {
    if (
      error instanceof KlaviyoError &&
      (['write_locked', 'bad_key', 'missing_scope', 'rate_limited'].includes(
        error.kind
      ) ||
        (error.kind === 'rejected' &&
          [400, 422].includes(error.details.status ?? 0)))
    ) {
      await finish(null)
      throw new SmsDraftFailure(
        'Klaviyo refused the draft. Review the account and try again.',
        409
      )
    }
    // A lost or unreadable response may have created a campaign. Read back only.
    return read()
  }
  return finish(remote)
}
