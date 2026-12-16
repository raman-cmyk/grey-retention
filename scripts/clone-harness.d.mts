export function captureCurrentFlow(
  fixture: { tenantId: string; referenceId: string },
  directory: string,
  options: {
    appUrl: string
    cookie: string
    db: unknown
    now?: () => number
    pause?: (ms: number) => Promise<void>
    fetcher?: typeof fetch
  }
): Promise<{
  job: unknown
  rendered: Buffer | null
  capture: {
    mode: string
    durationMs: number
    costMicro: number | null
    billingComplete: boolean
  }
}>
export function runHarness(
  manifestPath: string,
  output: string,
  options?: {
    live?: boolean
    review?: boolean
    env?: Record<string, string | undefined>
  }
): Promise<unknown[]>
