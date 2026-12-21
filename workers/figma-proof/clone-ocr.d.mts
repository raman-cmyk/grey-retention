import type { MeasuredCloneElement } from '../../features/figma-design/clone-generation-agents'
import type { CloneOcrLine } from '../../features/figma-design/clone-detection'
export function detailedTextFromTsv(
  tsv: string,
  sectionId: string
): CloneOcrLine[]
type Slot = { path: string; x: number; y: number }
export function measuredTextFromTsv(
  tsv: string,
  sectionId: string,
  slot: Slot
): MeasuredCloneElement[]
export function referenceTextDetector(): Promise<{
  measureDetailed(
    sectionId: string,
    bytes: Buffer,
    options?: { singleLine?: boolean }
  ): Promise<CloneOcrLine[]>
  measure(
    sectionId: string,
    bytes: Buffer,
    slot: Slot
  ): Promise<MeasuredCloneElement[]>
  close(): Promise<unknown>
}>
