export const phases: string[]
export function workflow(
  state: { version: number; id: string; next: number; [key: string]: unknown },
  sample: unknown,
  perform: (
    phase: string,
    request: unknown,
    binding: unknown
  ) => Promise<{ provider: unknown; execution: { costUsd: number } }>,
  checkpoint: (state: unknown, phase: string) => Promise<unknown>,
  savePreviews: (images: unknown) => Promise<unknown>
): Promise<{
  passed: boolean
  claudeCostUsd: number
  fileKey: string
  frames: unknown[]
}>
