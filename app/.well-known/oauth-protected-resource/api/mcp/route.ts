import {
  connectorOrigin,
  resourceMetadata
} from '@/features/client-design/oauth'
export function GET() {
  const origin = connectorOrigin()
  return origin
    ? Response.json(resourceMetadata(origin))
    : new Response(null, { status: 503 })
}
