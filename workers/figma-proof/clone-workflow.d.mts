export function cloneSession(input: Record<string, unknown>): Promise<string>
export function runMeasuredClone(input: {
  directory: string
  job: import('../../features/figma-design/jobs').FigmaJob
  call: (body: Record<string, unknown>) => Promise<Record<string, unknown>>
  sessionId?: string
  finishExport?: (
    input: Record<string, unknown>
  ) => Promise<Record<string, unknown>>
  source?: (input: Record<string, unknown>) => Promise<Record<string, unknown>>
  plan?: (input: Record<string, unknown>) => Promise<Record<string, unknown>>
  build?: (input: Record<string, unknown>) => Promise<Record<string, unknown>>
  glyphs?: (input: Record<string, unknown>) => Promise<unknown>
  connect?: (input: Record<string, unknown>) => Promise<string>
  log?: (value: unknown) => void
}): Promise<Record<string, unknown>>
