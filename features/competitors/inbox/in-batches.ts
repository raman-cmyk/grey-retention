/**
 * A list of ids read with `.in()` travels in the request's address; this
 * many keep it far under the length servers accept (as Observer's recheck
 * does, `observer-access.ts`).
 */
export const idsPerRead = 100

/**
 * The rows whose ids are in `ids`, read `idsPerRead` at a time (each with
 * `read`) and joined in batch order. The first failed read fails the whole
 * read. No ids, no read.
 */
export async function readInBatches<T, E>(
  ids: readonly string[],
  read: (batch: string[]) => PromiseLike<{ data: T[] | null; error: E | null }>
): Promise<{ data: T[]; error: null } | { data: null; error: E }> {
  const batches: string[][] = []
  for (let i = 0; i < ids.length; i += idsPerRead)
    batches.push(ids.slice(i, i + idsPerRead))
  const results = await Promise.all(batches.map((batch) => read(batch)))
  for (const result of results)
    if (result.error) return { data: null, error: result.error }
  return { data: results.flatMap((result) => result.data ?? []), error: null }
}
