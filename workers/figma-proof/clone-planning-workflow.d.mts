import type { FigmaJob } from '../../features/figma-design/jobs'
import { readCloneFonts } from './clone-fonts.mjs'
import { measureNativeCloneText } from './clone-text-fit.mjs'
export function planMeasuredClone(input: {
  directory: string
  job: FigmaJob
  binding: { fileKey?: string; file_key?: string; pages: { id: string }[] }
  sessionId: string
  sections: { id: string }[]
  call: (body: { action: string; [key: string]: unknown }) => Promise<unknown>
  readFonts?: typeof readCloneFonts
  measureText?: typeof measureNativeCloneText
  log?: (value: unknown) => void
}): Promise<{ status: 'planned' | 'flagged'; stage?: string }>
