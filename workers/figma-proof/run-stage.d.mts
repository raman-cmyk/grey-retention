export function atomicJson(path: string, value: unknown): Promise<void>
export function invoke(
  directory: string,
  kind?: string,
  queryFn?: unknown
): Promise<{ subtype: string; costUsd: number; result: string }>
export function runStage(
  directory: string,
  stage: string,
  request: { tool: string; args: Record<string, unknown> },
  binding: Record<string, unknown>,
  invokeFn?: (
    directory: string,
    kind: string
  ) => Promise<{ subtype: string; costUsd: number; result: string }>
): Promise<{
  execution: { subtype: string; costUsd: number; result: string }
  provider: unknown
}>
