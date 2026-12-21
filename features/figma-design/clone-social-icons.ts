import { cloneSocialIconPaths } from './clone-social-icon-paths'
/** Fixed local vectors only; an icon cannot silently link to a different platform. */
export function cloneSocialIconSvg(name: string, url: string, colour: string) {
  if (!/^#[a-f0-9]{6}$/i.test(colour)) return null
  let host: string
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:' || u.username || u.password) return null
    host = u.hostname.replace(/^www\./, '')
  } catch {
    return null
  }
  const hosts: Record<string, keyof typeof cloneSocialIconPaths> = {
      'facebook.com': 'facebook',
      'instagram.com': 'instagram',
      'tiktok.com': 'tiktok',
      'youtube.com': 'youtube',
      'youtu.be': 'youtube',
      'pinterest.com': 'pinterest',
      'x.com': 'x',
      'twitter.com': 'x'
    },
    platform = hosts[host],
    normalized = name
      .toLowerCase()
      .replace(/logo|icon|social|brand|[^a-z]/g, '')
  if (
    !platform ||
    !(normalized === platform || (platform === 'x' && normalized === 'twitter'))
  )
    return null
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path fill="' +
    colour +
    '" d="' +
    cloneSocialIconPaths[platform] +
    '"/></svg>'
  )
}
