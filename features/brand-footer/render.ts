import {
  fontStack,
  inkOn,
  safeColor,
  type BlockBrand
} from '@/features/blocks/brand'
import { footerHtml } from '@/features/blocks/klaviyo-tags'

/**
 * The footers an owner can choose from (GROS-FOOTER-001). The layouts are the
 * ones brands in the email library use most; each is drawn with the owner's
 * own logo, colours and profile links. The unsubscribe line always sits on a
 * light background: Klaviyo writes those links itself, in its own colour.
 */
export const footerStyles = [
  { key: 'simple', name: 'Simple' },
  { key: 'left', name: 'Left aligned' },
  { key: 'logo', name: 'Logo' },
  { key: 'social', name: 'Social links' },
  { key: 'logo_social', name: 'Logo and social links' },
  { key: 'band', name: 'Colour band' }
] as const

export type FooterStyle = (typeof footerStyles)[number]['key']
export type FooterSocial = { platform: string; url: string }
export type BrandFooter = { style: FooterStyle; socials: FooterSocial[] }

/** In a library copy: why the original's footer gives way to the owner's own. */
export const footerChosenWhy = 'is the footer chosen for every email'

export const isFooterStyle = (value: unknown): value is FooterStyle =>
  footerStyles.some(({ key }) => key === value)
export const needsSocials = (style: FooterStyle) =>
  style === 'social' || style === 'logo_social'

/** Around every chosen footer, so a check can tell GROS's footer from the email
 * above it and a revised draft drops the old copy. Other makers escape their
 * words and refuse comments; a Claude design loses any marks of its own first
 * (`withoutFooterMarks`). */
const start = '<!--gros-footer-->'
const end = '<!--/gros-footer-->'
const marked = new RegExp(`${start}[\\s\\S]*?${end}`, 'g')
export const withoutFooter = (html: string) => html.replace(marked, '')
/** Also takes out a lone mark, which would hide what follows it from checks. */
export const withoutFooterMarks = (html: string) =>
  withoutFooter(html).replaceAll(start, '').replaceAll(end, '')

const platformNames: Record<string, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  pinterest: 'Pinterest',
  x: 'X',
  linkedin: 'LinkedIn',
  threads: 'Threads'
}
// Braces too: a name can never become a Klaviyo tag.
const escape = (text: string) =>
  text
    // Named: the Klaviyo push reads a picture's address with `&amp;` only.
    .replaceAll('&', '&amp;')
    .replace(/[<>"'{}]/g, (c) => `&#${c.charCodeAt(0)};`)

function httpsUrl(value: string | undefined) {
  try {
    const url = new URL(value ?? '')
    return url.protocol === 'https:' && !url.username && !url.password
      ? escape(url.href)
      : null
  } catch {
    return null
  }
}

type FooterBrand = Pick<
  BlockBrand,
  'name' | 'logo' | 'logoOnDark' | 'font' | 'ink' | 'dark'
>

/** The logo a footer shows, if any: the checks accept exactly this picture. */
export function footerLogo(style: FooterStyle, brand: FooterBrand) {
  if (style === 'band') return brand.logoOnDark ?? null
  return style === 'logo' || style === 'logo_social'
    ? (brand.logo ?? null)
    : null
}

/** One whole footer, as a table that fills the width it is placed in. */
export function brandFooterHtml(
  brand: FooterBrand,
  footer: BrandFooter,
  mode: 'klaviyo' | 'preview'
) {
  const { style } = footer
  const font = escape(fontStack(brand.font)).replaceAll('&#39;', "'")
  const align = style === 'left' ? 'left' : 'center'
  const dark = safeColor(brand.dark, '#121212')
  const color = style === 'band' ? inkOn(dark) : safeColor(brand.ink, '#121212')
  const text = (size: number, tint: string) =>
    `margin:0;font-family:${font};font-size:${size}px;line-height:1.6;color:${tint};text-align:${align}`
  const logo = httpsUrl(footerLogo(style, brand) ?? undefined)
  const name = escape(brand.name)
  const mark = logo
    ? `<img src="${logo}" alt="${name}" height="36" style="display:block;margin:0 auto;height:36px;width:auto;max-width:200px;border:0">`
    : `<p style="${text(20, color)};font-weight:700">${name}</p>`
  const socials = footer.socials.flatMap(({ platform, url }) => {
    const href = httpsUrl(url)
    const label = platformNames[platform]
    return href && label
      ? `<a href="${href}" style="color:${color};text-decoration:underline">${label}</a>`
      : []
  })
  const top = [
    ...(style === 'logo' || style === 'logo_social' || style === 'band'
      ? [mark]
      : []),
    ...(socials.length && (needsSocials(style) || style === 'band')
      ? [`<p style="${text(14, color)}">${socials.join(' &nbsp; ')}</p>`]
      : [])
  ].join(
    '<div style="height:12px;font-size:12px;line-height:12px">&nbsp;</div>'
  )
  const row = (inner: string, background: string, padding: string) =>
    `<tr><td align="${align}" bgcolor="${background}" style="background-color:${background};padding:${padding}">${inner}</td></tr>`
  const base = style === 'simple' ? '#f3f3f3' : '#ffffff'
  return `${start}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${
    top
      ? row(
          top,
          style === 'band' ? dark : base,
          style === 'band' ? '28px 24px' : '28px 24px 0'
        )
      : ''
  }${row(`<p style="${text(12, '#555555')}">${footerHtml(mode, brand.name)}</p>`, base, top ? '20px 24px 32px' : '24px 24px 32px')}</table>${end}`
}
