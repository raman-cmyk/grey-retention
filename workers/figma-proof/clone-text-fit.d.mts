import type {
  NativeTextSpec,
  NativeInkFit
} from '../../features/figma-design/clone-native-text'
import { runStage } from './run-stage.mjs'
export function measureNativeCloneText(input: {
  directory: string
  tenantId: string
  pageId: string
  fileKey: string
  sessionId: string
  jobId: string
  round: number | string
  specs: NativeTextSpec[]
  perform?: typeof runStage
}): Promise<NativeInkFit[]>
