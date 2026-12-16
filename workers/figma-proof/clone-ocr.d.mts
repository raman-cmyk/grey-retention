import type { MeasuredCloneElement } from '../../features/figma-design/clone-generation-agents'
type Slot = { path: string; x: number; y: number }
export function measuredTextFromTsv(
  tsv: string,
  sectionId: string,
  slot: Slot
): MeasuredCloneElement[]
export function referenceTextDetector(): Promise<{
  measure(
    sectionId: string,
    bytes: Buffer,
    slot: Slot
  ): Promise<MeasuredCloneElement[]>
  close(): Promise<unknown>
}>
