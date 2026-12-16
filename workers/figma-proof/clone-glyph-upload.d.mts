export function uploadCloneGlyphs(input: {
  directory: string
  job: { id: string }
  planned: {
    mapRound: number
    copyRound: number
    designs: { fits: { screenshotDigest: string }[] }[]
  }
  call: (body: Record<string, unknown>) => Promise<unknown>
}): Promise<{ stored: number }>
