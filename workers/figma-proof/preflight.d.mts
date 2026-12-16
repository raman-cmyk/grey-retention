export const endpoint: string
export function options(directory: string): {
  env: Record<string, string | undefined>
  [key: string]: unknown
}
export function discover(directory: string): Promise<{
  status: string
  tools: string[]
  liveProofPassed: boolean
  anthropicConfigured?: boolean
}>
