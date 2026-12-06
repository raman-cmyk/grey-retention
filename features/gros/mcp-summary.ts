/** A complete JSON value with explicit omissions, never a sliced JSON string. */
export function boundedMcpResult(value: unknown, limit = 10000): unknown {
  const omitted = new Set<string>()
  const compact = (
    node: unknown,
    path: string,
    depth: number,
    take: number
  ): unknown => {
    if (depth > 14) {
      omitted.add(path)
      return '[Nested content omitted]'
    }
    if (typeof node === 'string' && node.length > take * 150) {
      omitted.add(path)
      return node.slice(0, take * 150) + ' [continued content omitted]'
    }
    if (Array.isArray(node)) {
      if (node.length > take) omitted.add(path)
      return node
        .slice(0, take)
        .map((v, i) => compact(v, `${path}[${i}]`, depth + 1, take))
    }
    if (node && typeof node === 'object')
      return Object.fromEntries(
        Object.entries(node).map(([k, v]) => [
          k,
          compact(v, `${path}.${k}`, depth + 1, take)
        ])
      )
    return node
  }
  if (JSON.stringify(value).length <= limit) return value
  for (const take of [30, 15, 8, 3, 1]) {
    omitted.clear()
    const data = compact(value, 'result', 0, take)
    const result = {
      data,
      partial: true,
      omitted: [...omitted].slice(0, 20),
      note: 'Bounded result. Read a specific resource or request fewer fields to inspect omitted content. Do not claim a complete audit or account count.'
    }
    if (JSON.stringify(result).length <= limit) return result
  }
  return {
    partial: true,
    error:
      'This resource is too large. Request selected fields or one resource at a time.'
  }
}
