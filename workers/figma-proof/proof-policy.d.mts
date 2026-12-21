export const proofTools: Set<string>
export function checkedRequest(
  request: { tool: string; args: Record<string, unknown> },
  binding: {
    assetCount?: number
    workspaceTenant?: string
    workspaceFileName?: string
    planKey?: string
    fileKey?: string
    frameId?: string
    photoId?: string
    code?: string
    imageGenerated?: boolean
  }
): { tool: string; args: Record<string, unknown> }
export function resultObject(result: unknown): Record<string, unknown>
export function budgetRemaining(cap: number, spent: number): number
