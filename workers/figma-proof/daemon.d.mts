export type WorkerDaemonConfig = {
  directory: string
  pollMs: number
  timeoutMs: number
  port: number
}
export function daemonConfig(
  env?: Record<string, string | undefined>
): WorkerDaemonConfig
export function runOneProcess(
  config: WorkerDaemonConfig,
  options?: { signal?: AbortSignal; spawnFn?: unknown }
): Promise<{ completed: 0 | 1 }>
export function pollWorker(
  config: WorkerDaemonConfig,
  options?: {
    signal?: AbortSignal
    checkConnection?: (directory: string) => Promise<{ status: string }>
    runOne?: (
      config: WorkerDaemonConfig,
      options: { signal?: AbortSignal }
    ) => Promise<{ completed: 0 | 1 }>
    sleep?: (milliseconds: number) => Promise<void>
    log?: (value: string) => void
    onStatus?: (state: { status: string; connected: boolean }) => void
  }
): Promise<void>
export function startDaemon(
  env?: Record<string, string | undefined>
): Promise<void>
