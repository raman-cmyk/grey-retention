export const endpoint: string
export function options(directory: string): {
  env: Record<string, string | undefined>
  [key: string]: unknown
}
export function discover(
  directory: string,
  queryFn?: (input: unknown) => {
    mcpServerStatus: () => Promise<
      { name: string; status: string; tools?: { name: string }[] }[]
    >
    reconnectMcpServer: (name: string) => Promise<void>
    close: () => void
  }
): Promise<{
  status: string
  tools: string[]
  liveProofPassed: boolean
  anthropicConfigured?: boolean
}>
