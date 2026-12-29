import { NextResponse } from 'next/server'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { readCredits, readCreditUsage } from '@/features/credits/data'

export const runtime = 'nodejs'

/** CREDITS-002: what new work usually takes, and what is left for it. */
export async function GET() {
  const reply = (body: unknown, status = 200) =>
    NextResponse.json(body, {
      status,
      headers: { 'cache-control': 'private, no-store' }
    })
  const context = await resolveRequestContext('client')
  if (!context || context.kind !== 'client')
    return reply({ error: 'Sign in to continue.' }, 401)
  const [credits, usage] = await Promise.all([
    readCredits(context),
    readCreditUsage(context)
  ])
  return reply({
    leftMicro: credits ? credits.freeLeftMicro + credits.boughtLeftMicro : null,
    usual: usage?.usual ?? {}
  })
}
