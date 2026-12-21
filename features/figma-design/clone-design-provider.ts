import 'server-only'

export type CloneDesignProvider = 'gemini' | 'anthropic'

/** Existing jobs keep their original provider when the deployment setting changes. */
export function cloneDesignProvider(
  request: Readonly<Record<string, unknown>>
): CloneDesignProvider {
  const provider = request.cloneDesignProvider ?? 'gemini'
  if (provider !== 'gemini' && provider !== 'anthropic')
    throw new Error('Invalid reference design provider')
  return provider
}
