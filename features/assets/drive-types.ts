export type DriveImage = { id: string; name: string; resourceKey?: string }
export type DriveFolder = { id: string; resourceKey?: string }
export type DriveListing = {
  files: DriveImage[]
  limited: boolean
  warnings?: string[]
}
export type DriveOutcome = {
  id: string
  name: string
  status: 'stored' | 'duplicate' | 'failed'
  error?: string
}
export const driveBatchSize = 2
export const driveFileLimit = 100
