import 'server-only'
import { after, NextResponse } from 'next/server'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { crawlCommand, crawlSchema, libraryCommand } from './crawl-data'
import { continueLibraryCrawl } from './crawl-continuation'
import { runLibraryCrawl } from './crawl-worker'

const headers = { 'cache-control': 'no-store' }
export async function adminCrawl(request: Request, mutate: boolean) {
  const auth = await resolveRequestContext('admin')
  if (!auth || auth.kind !== 'admin')
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers }
    )
  if (mutate && auth.adminRole !== 'super_admin')
    return NextResponse.json(
      { error: 'Super admin required' },
      { status: 403, headers }
    )
  const db = await createClient()
  if (!db)
    return NextResponse.json(
      { error: 'Library unavailable' },
      { status: 503, headers }
    )
  let command: 'read' | 'start' | 'pause' | 'resume' | 'wake' = 'read'
  if (mutate) {
    if (request.headers.get('origin') !== new URL(request.url).origin)
      return NextResponse.json(
        { error: 'Invalid origin' },
        { status: 403, headers }
      )
    if (Number(request.headers.get('content-length') ?? 0) > 1024)
      return NextResponse.json(
        { error: 'Request too large' },
        { status: 413, headers }
      )
    let input: unknown
    try {
      const raw = await request.text()
      if (raw.length > 1024) throw Error()
      input = JSON.parse(raw)
    } catch {
      return NextResponse.json(
        { error: 'Invalid request' },
        { status: 400, headers }
      )
    }
    const parsed = crawlCommand.safeParse(
      (input as { command?: unknown } | null)?.command
    )
    if (!parsed.success)
      return NextResponse.json(
        { error: 'Invalid command' },
        { status: 400, headers }
      )
    command = parsed.data
  }
  try {
    const crawl = crawlSchema.nullable().parse(
      await libraryCommand(db, 'admin_library_crawl', {
        command: command === 'wake' ? 'read' : command
      })
    )
    if (mutate && command !== 'pause' && crawl?.status === 'running') {
      const service = createServiceClient()
      if (!service)
        return NextResponse.json(
          { error: 'Crawl worker unavailable', crawl },
          { status: 503, headers }
        )
      after(async () => {
        const result = await runLibraryCrawl(service)
        if (result.processed > 0 && !result.error)
          await continueLibraryCrawl(service)
      })
    }
    return NextResponse.json({ crawl }, { headers })
  } catch {
    return NextResponse.json(
      { error: 'Could not open the crawl. Try again.' },
      { status: 503, headers }
    )
  }
}
