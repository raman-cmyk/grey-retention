import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { sameGrosOrigin } from '@/features/gros/request-origin'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import {
  startReferenceCampaign,
  getReferenceCampaign,
  saveReferenceCampaign,
  suggestReferenceCampaignCopy,
  suggestReferenceDraftRevision,
  scheduleReferenceCampaign,
  retryReferenceCampaign,
  acceptClientDesign,
  downloadReferenceCampaign,
  pullBackReferenceCampaign
} from '@/features/email-replica/campaign-actions'
export const runtime = 'nodejs'
export const maxDuration = 300
export async function POST(request: NextRequest) {
  if (!sameGrosOrigin(request))
    return NextResponse.json(
      { error: 'Request origin is unavailable.' },
      { status: 403 }
    )
  const context = await resolveRequestContext('client')
  if (!context || context.kind !== 'client')
    return NextResponse.json({ error: 'Sign in to continue.' }, { status: 401 })
  const parsed = z
    .object({
      op: z.enum([
        'start',
        'read',
        'save',
        'suggest-copy',
        'revise-draft',
        'schedule',
        'retry',
        'accept',
        'download',
        'pullback'
      ]),
      input: z.unknown()
    })
    .strict()
    .safeParse(await request.json().catch(() => null))
  if (!parsed.success)
    return NextResponse.json(
      { error: 'Invalid campaign request.' },
      { status: 400 }
    )
  const { op, input } = parsed.data
  const result = await {
    start: startReferenceCampaign,
    read: getReferenceCampaign,
    save: saveReferenceCampaign,
    'suggest-copy': suggestReferenceCampaignCopy,
    'revise-draft': suggestReferenceDraftRevision,
    schedule: scheduleReferenceCampaign,
    retry: retryReferenceCampaign,
    accept: acceptClientDesign,
    download: downloadReferenceCampaign,
    pullback: pullBackReferenceCampaign
  }[op](input)
  return NextResponse.json(result, { headers: { 'cache-control': 'no-store' } })
}
