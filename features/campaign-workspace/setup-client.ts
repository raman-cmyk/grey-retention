export async function setupCall<T>(input: unknown): Promise<T> {
  const response = await fetch('/api/v1/campaign-setups', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
    cache: 'no-store'
  })
  const body = await response.json().catch(() => null)
  if (!response.ok || !body || body.error)
    throw new Error(body?.error ?? 'Campaign setup is unavailable. Try again.')
  return body as T
}
