export const socialHosts = {
  instagram: ['instagram.com'],
  facebook: ['facebook.com'],
  tiktok: ['tiktok.com'],
  youtube: ['youtube.com'],
  pinterest: ['pinterest.com'],
  x: ['x.com', 'twitter.com'],
  linkedin: ['linkedin.com'],
  threads: ['threads.com', 'threads.net']
} as const

export const socialPlatforms = [
  'instagram',
  'facebook',
  'tiktok',
  'youtube',
  'pinterest',
  'x',
  'linkedin',
  'threads'
] as const
export type SocialPlatform = (typeof socialPlatforms)[number]

export function socialProfileUrl(platform: SocialPlatform, input: string) {
  try {
    const url = new URL(input)
    const host = url.hostname.replace(/^www\./, '')
    if (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      socialHosts[platform].some((candidate) => candidate === host) &&
      url.pathname !== '/'
    )
      return url.href
  } catch {
    return null
  }
  return null
}

export const socialIconPath = (id: string, appearance: 'light' | 'dark') =>
  `/api/client-design/social-icon/${id}/${appearance}`
