import 'server-only'

export function connectorOrigin(env = process.env) {
  const production =
    env.VERCEL_ENV === 'production' && env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`
      : undefined
  const options = env.GROS_CLIENT_DESIGN_ORIGIN
    ? [env.GROS_CLIENT_DESIGN_ORIGIN]
    : [env.NEXT_PUBLIC_APP_URL, production]
  for (const raw of options) {
    if (!raw) continue
    try {
      const url = new URL(raw)
      if (url.protocol === 'https:' && url.origin === url.href.slice(0, -1))
        return url.origin
    } catch {
      /* Try the next configured canonical origin. */
    }
  }
  return null
}

export function clientDesignCutover() {
  return process.env.VERCEL_ENV === 'production' || Boolean(connectorOrigin())
}

export function isConnectorHost(request: Request, origin: string) {
  // Next can construct the request URL using the application server's local
  // address. Match the public Host against the configured canonical host.
  const host = request.headers.get('host') ?? new URL(request.url).host
  return host.toLowerCase() === new URL(origin).host
}
