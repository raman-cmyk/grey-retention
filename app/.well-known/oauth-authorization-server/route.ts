import { connectorOrigin, oauthMetadata } from '@/features/client-design/oauth'
export function GET() {
  const origin = connectorOrigin()
  return origin
    ? Response.json(oauthMetadata(origin))
    : new Response(null, { status: 503 })
}
