import type { FigmaJob } from '../../features/figma-design/jobs'
import type { CloneFontInventory } from '../../features/figma-design/clone-font-inventory'
export function readCloneFonts(input: {
  directory: string
  job: FigmaJob
  binding: { fileKey?: string; file_key?: string }
  sessionId: string
}): Promise<CloneFontInventory>
