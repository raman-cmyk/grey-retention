export function prepareMeasuredClone(input: {
  directory: string
  job: import('../../features/figma-design/jobs').FigmaJob
  call: (body: Record<string, unknown>) => Promise<Record<string, unknown>>
  analyse?: (input: Record<string, unknown>) => Promise<unknown>
  refine?: (input: Record<string, unknown>) => Promise<unknown>
  log?: (v: unknown) => void
}): Promise<{
  status: string
  sections: { id: string }[]
  objectMasks: Record<string, unknown>
}>
