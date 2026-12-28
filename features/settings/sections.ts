export const settingsSections = [
  { id: 'general', label: 'General' },
  { id: 'campaigns', label: 'Campaign rules' },
  { id: 'connections', label: 'Connections' },
  { id: 'team', label: 'Team & access' },
  { id: 'credits', label: 'Credits' },
  { id: 'activity', label: 'Activity' },
  { id: 'help', label: 'Help & feedback' }
] as const

export type SettingsSection = (typeof settingsSections)[number]['id']

export function settingsSectionOf(value: unknown): SettingsSection | null {
  return settingsSections.find((section) => section.id === value)?.id ?? null
}

/** Preserve links from Audiences, profile, support history and OAuth callbacks. */
export function sectionForAnchor(hash: string): SettingsSection | null {
  const anchors: Record<string, SettingsSection> = {
    general: 'general',
    account: 'general',
    timezone: 'general',
    campaigns: 'campaigns',
    offers: 'campaigns',
    codes: 'campaigns',
    flows: 'campaigns',
    connections: 'connections',
    klaviyo: 'connections',
    'klaviyo-mcp': 'connections',
    shopify: 'connections',
    'meta-ads': 'connections',
    team: 'team',
    credits: 'credits',
    activity: 'activity',
    changes: 'activity',
    support: 'help',
    requests: 'help'
  }
  const key = hash.replace(/^#/, '')
  return Object.hasOwn(anchors, key) ? anchors[key] : null
}
