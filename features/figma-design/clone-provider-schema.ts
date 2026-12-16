/** Keep the provider grammar small. The original Zod schema still validates every answer. */
export function cloneProviderSchema(
  schema: Record<string, unknown>
): Record<string, unknown> {
  const supported = new Set([
    'type',
    'properties',
    'items',
    'required',
    'enum',
    'anyOf',
    'additionalProperties'
  ])
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(visit)
    if (!value || typeof value !== 'object') return value
    const out: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(value)) {
      if (!supported.has(key)) continue
      out[key] =
        key === 'properties'
          ? Object.fromEntries(
              Object.entries(child as Record<string, unknown>).map(
                ([name, definition]) => [name, visit(definition)]
              )
            )
          : visit(child)
    }
    if (
      Array.isArray(out.anyOf) &&
      out.anyOf.every(
        (v) =>
          v &&
          typeof v === 'object' &&
          Object.keys(v).length === 1 &&
          typeof v.type === 'string'
      )
    ) {
      out.type = out.anyOf.map((v) => v.type)
      delete out.anyOf
    }
    return out
  }
  return visit(schema) as Record<string, unknown>
}
