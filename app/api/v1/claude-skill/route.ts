import { resolveRequestContext } from '@/features/auth/application/request-context'
import { openSkill, skillFile } from '@/features/new-clients/store'

/**
 * ONB-CLIENT-001: the design skill a store owner adds to their own Claude.
 * Owners only: they are the ones who connect it.
 */
export async function GET() {
  const headers = { 'Cache-Control': 'private, no-store' }
  const context = await resolveRequestContext('client')
  if (!context) return new Response(null, { status: 401, headers })
  if (context.kind !== 'client' || context.tenantRole !== 'owner')
    return new Response(null, { status: 403, headers })
  const zip = await openSkill()
  if (!zip) return new Response(null, { status: 404, headers })
  return new Response(zip, {
    headers: {
      ...headers,
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${skillFile}"`,
      'X-Content-Type-Options': 'nosniff'
    }
  })
}
