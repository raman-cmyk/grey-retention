/** The answer, or an error once `ms` have passed: nobody waits longer. */
export async function inTime<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(Object.assign(new Error('slow'), { code: 'too_slow' })),
          ms
        )
      })
    ])
  } finally {
    clearTimeout(timer)
  }
}
