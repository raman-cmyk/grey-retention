import type { FigmaJob } from '../../features/figma-design/jobs'
import type { MeasuredReferenceSection } from '../../features/figma-design/clone-measure-reference'
export function analyseMeasuredClone(input: {
  directory: string
  job: FigmaJob
  call: (body: { action: string; [key: string]: unknown }) => Promise<unknown>
  stopAfterAnalysis?: boolean
  initial?: { revision: number; measurements: unknown }
  log?: (value: unknown) => void
}): Promise<{
  status?: 'flagged' | 'analysed' | 'needs-remeasurement'
  stage?: string
  sections: MeasuredReferenceSection[]
  analyses: unknown[]
  revision?: number
}>
