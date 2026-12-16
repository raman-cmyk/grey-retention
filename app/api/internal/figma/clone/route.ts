import { NextResponse, type NextRequest } from 'next/server'
import { createServiceClient } from '@/lib/supabase/service'
import { figmaWorkerAccess } from '@/features/figma-design/runtime'
import { runCloneRuntime } from '@/features/figma-design/clone-runtime'
export const maxDuration = 300
const headers = { 'Cache-Control': 'no-store' }
export async function POST(request: NextRequest) {
  const db = createServiceClient()
  try {
    const denied = await figmaWorkerAccess(
      request.headers.get('authorization'),
      db
    )
    if (denied || !db)
      return NextResponse.json(
        { error: 'Clone worker unavailable' },
        { status: denied ?? 503, headers }
      )
    const body = await request.text()
    if (Buffer.byteLength(body) > 3800000)
      return NextResponse.json(
        { error: 'Clone stage too large' },
        { status: 413, headers }
      )
    return NextResponse.json(await runCloneRuntime(db, JSON.parse(body)), {
      headers
    })
  } catch (error) {
    const code =
      error instanceof Error && /^clone_[a-zA-Z0-9:_-]+$/.test(error.message)
        ? error.message
        : 'clone_stage_not_accepted'
    return NextResponse.json({ error: code }, { status: 409, headers })
  }
}
