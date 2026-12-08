/** One photo to cut out, as the app hands it out (IMG-CUT-001). */
export type CutoutJob = {
  job: string
  lease: string
  photo: string
  upload: string
}
type Cut = { image: Buffer; width: number; height: number }
type Tools = {
  download?: (url: string, ms: number) => Promise<Buffer>
  cutOut?: (photo: Buffer, ms: number) => Promise<Cut>
  upload?: (url: string, image: Buffer, ms: number) => Promise<void>
}
type Resolve = (
  host: string,
  options: { all: true }
) => Promise<{ address: string; family: number }[]>
type Report =
  | { job: string; lease: string; width: number; height: number; bytes: number }
  | { job: string; lease: string; failure: string }

export const perRun: number
export const runBudgetMs: number
export const leaseMs: number
export const maxPhotoBytes: number
export const maxCutoutBytes: number
export const failures: Set<string>
export function publicPhotoUrl(value: string): boolean
export function download(
  url: string,
  ms: number,
  fetcher?: typeof fetch,
  resolve?: Resolve
): Promise<Buffer>
export function publicHost(host: string, resolve?: Resolve): Promise<boolean>
export function pngSize(image: Buffer): { width: number; height: number } | null
export function modelAnswer(stdout: string): Record<string, unknown> | null
export function cutCommand(
  input: string,
  output: string,
  ms: number,
  env?: Record<string, string | undefined>
): { file: string; args: string[]; env: Record<string, string> }
export function cutOut(
  photo: Buffer,
  ms: number,
  env?: Record<string, string | undefined>
): Promise<Cut>
export function testPicture(side?: number): Buffer
export function tryOut(
  cut?: (
    photo: Buffer,
    ms: number,
    env?: Record<string, string | undefined>
  ) => Promise<unknown>
): Promise<boolean>
export function work(
  job: CutoutJob,
  leaseLeft: () => number,
  tools?: Tools
): Promise<Report>
export function run(input: {
  base: string
  secret: string
  log?: (line: string) => void
  now?: () => number
  tools?: Tools
}): Promise<{ done: number; failed: number; lost: number }>
