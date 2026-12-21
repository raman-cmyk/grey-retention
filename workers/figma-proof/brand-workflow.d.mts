export function runBrandDesign(
  directory: string,
  input: unknown,
  perform?: (...args: unknown[]) => Promise<unknown>
): Promise<Record<string, unknown>>
