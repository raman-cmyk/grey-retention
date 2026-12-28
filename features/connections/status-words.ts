/** NAV-STATUS-001: what the top bar knows about Klaviyo and Claude. */
export type KlaviyoStatus = {
  state: 'active' | 'sync_failed' | 'refused' | 'not_connected' | 'unknown'
  /** When campaigns were last pulled from Klaviyo. */
  at: string | null
  /** A click may pull campaigns now (connected live). */
  canSync: boolean
}
export type ClaudeStatus = {
  state: 'active' | 'quiet' | 'waiting' | 'not_connected' | 'unknown'
  /** When Claude last checked GROS for jobs. */
  at: string | null
}
export type ConnectionStatus = {
  klaviyo: KlaviyoStatus
  /** Null for a member who is not an owner: only owners connect Claude. */
  claude: ClaudeStatus | null
}

/** "just now", "2 min ago", "3 h ago", "2 d ago". */
export function agoLabel(at: string, now: number) {
  const minutes = Math.floor((now - Date.parse(at)) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h ago`
  return `${Math.floor(minutes / 1440)} d ago`
}

export function klaviyoWords(status: KlaviyoStatus, now: number) {
  switch (status.state) {
    case 'active':
      return status.at
        ? `Klaviyo is active. Synced ${agoLabel(status.at, now)}`
        : 'Klaviyo is active'
    case 'sync_failed':
      return status.at
        ? `The last Klaviyo sync failed. Synced ${agoLabel(status.at, now)}`
        : 'The last Klaviyo sync failed'
    case 'refused':
      return 'Klaviyo is not active. Check your key'
    case 'not_connected':
      return 'Klaviyo is not connected'
    case 'unknown':
      return 'Klaviyo status unavailable'
  }
}

export function claudeWords(status: ClaudeStatus, now: number) {
  switch (status.state) {
    case 'active':
      return status.at
        ? `Claude is active. Checked ${agoLabel(status.at, now)}`
        : 'Claude is active'
    case 'quiet':
      return status.at
        ? `Claude is not active. Last checked ${agoLabel(status.at, now)}`
        : 'Claude is not active'
    case 'waiting':
      return 'Claude is connected but has not checked for jobs yet'
    case 'not_connected':
      return 'Claude is not connected'
    case 'unknown':
      return 'Claude status unavailable'
  }
}
