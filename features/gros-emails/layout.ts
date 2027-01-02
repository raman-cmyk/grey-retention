/**
 * EMAIL-SET-001: the one look of every email GROS itself sends (sign-in,
 * team, notices, support). Pure: words in, `{ subject, html, text }` out.
 * Email-safe HTML: tables, inline styles, pictures by full address, and it
 * reads the same with pictures blocked or the font missing.
 */

/** A picture in public/email-previews/img (scripts/gros-email-art.mjs). */
export type EmailArt =
  | 'confirm'
  | 'reset'
  | 'change-email'
  | 'email-changed'
  | 'password-changed'
  | 'team-invite'
  | 'admin-invite'
  | 'welcome'
  | 'plan-ready'
  | 'drafts-ready'
  | 'results-in'
  | 'popup-alert'
  | 'need-stopped'
  | 'credits'
  | 'support-answer'
  | 'new-message'

/** The color behind each picture, also seen while pictures are blocked. */
const band: Record<EmailArt, string> = {
  confirm: '#CFE6FF',
  reset: '#B9F26C',
  'change-email': '#FFD3B6',
  'email-changed': '#CFE6FF',
  'password-changed': '#14401F',
  'team-invite': '#B9F26C',
  'admin-invite': '#14401F',
  welcome: '#B9F26C',
  'plan-ready': '#CFE6FF',
  'drafts-ready': '#FFD3B6',
  'results-in': '#B9F26C',
  'popup-alert': '#FFD3B6',
  'need-stopped': '#CFE6FF',
  credits: '#14401F',
  'support-answer': '#CFE6FF',
  'new-message': '#B9F26C'
}

export type EmailWords = {
  art: EmailArt
  subject: string
  /** The line an inbox shows after the subject. */
  preheader: string
  title: string
  /** One short paragraph each. `**bold**` marks what matters. */
  body: string[]
  /** Someone's own words, set apart from GROS's. */
  quote?: string
  steps?: { title: string; text: string }[]
  button?: { label: string; href: string }
  /** Also prints the button's link, for a mail app that breaks buttons. */
  showLink?: boolean
  /** Small print under the button. */
  note?: string
  /** Why this person gets this email. */
  reason: string
  /** Where to turn these emails off, when they can be. */
  settings?: string
}
export type BuiltEmail = { subject: string; html: string; text: string }

export const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!
  )

/** One header line: no line breaks, hidden characters or endless text. */
export const oneLine = (text: string, max = 150) =>
  text
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ')
    .trim()
    .slice(0, max)

const font = "Urbanist,'Helvetica Neue',Helvetica,Arial,sans-serif"
const ink = '#0F1410'
const soft = '#3F463E'
const stone = '#5F665E'
const forest = '#14401F'
const page = '#F2F3F0'

/** Escaped, with `**bold**` as bold and line breaks kept. */
const rich = (text: string) =>
  escapeHtml(text)
    .replace(
      /\*\*(.+?)\*\*/g,
      `<strong style="font-weight:700;color:${ink};">$1</strong>`
    )
    .replace(/\r?\n/g, '<br>')
const plain = (text: string) => text.replace(/\*\*(.+?)\*\*/g, '$1')

const row = (style: string, inner: string, cls = '') =>
  `<tr><td${cls ? ` class="${cls}"` : ''} style="${style}font-family:${font};">${inner}</td></tr>`

/** `origin`: the live app's https address, which serves the pictures. */
export function buildEmail(words: EmailWords, origin: string): BuiltEmail {
  const base = origin.replace(/\/+$/, '')
  const picture = `${base}/email-previews/img/${words.art}.png`
  const subject = oneLine(words.subject)
  const color = band[words.art]
  const altColor = color === forest ? '#FFFFFF' : forest

  const rows = [
    row(
      `padding:0;font-size:38px;line-height:42px;font-weight:700;letter-spacing:-0.8px;color:${ink};`,
      rich(words.title),
      'h1 ink'
    ),
    ...words.body.map((p) =>
      row(
        `padding:16px 0 0;font-size:18px;line-height:28px;color:${soft};word-break:break-word;`,
        rich(p),
        'soft'
      )
    ),
    ...(words.quote
      ? [
          row(
            `padding:20px 0 0;`,
            `<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr><td class="ink" style="border-left:4px solid #B9F26C;padding:2px 0 2px 18px;font-family:${font};font-size:18px;line-height:28px;color:${ink};word-break:break-word;">${escapeHtml(words.quote).replace(/\r?\n/g, '<br>')}</td></tr></table>`
          )
        ]
      : []),
    ...(words.steps ?? []).map((step, n) =>
      row(
        `padding:${n ? 18 : 26}px 0 0;`,
        `<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr><td valign="top" width="44" class="forest" style="width:44px;font-family:${font};font-size:30px;line-height:32px;font-weight:700;color:${forest};">${n + 1}</td><td valign="top" style="font-family:${font};"><div class="ink" style="font-size:18px;line-height:26px;font-weight:700;color:${ink};">${rich(step.title)}</div><div class="soft" style="font-size:16px;line-height:24px;color:${soft};">${rich(step.text)}</div></td></tr></table>`
      )
    ),
    ...(words.button
      ? [
          row(
            'padding:28px 0 0;',
            `<table role="presentation" class="btn-t" border="0" cellpadding="0" cellspacing="0"><tr><td align="center" bgcolor="${forest}" style="background-color:${forest};border-radius:8px;mso-padding-alt:18px 34px;"><a class="btn-a" href="${escapeHtml(words.button.href)}" target="_blank" style="display:inline-block;padding:17px 34px;border-radius:8px;background-color:${forest};font-family:${font};font-size:18px;line-height:24px;font-weight:700;color:#FFFFFF;text-align:center;text-decoration:none;mso-padding-alt:0;">${escapeHtml(words.button.label)}</a></td></tr></table>`
          )
        ]
      : []),
    ...(words.button && words.showLink
      ? [
          row(
            `padding:26px 0 0;font-size:15px;line-height:23px;color:${stone};word-break:break-all;`,
            `If the button does not work, open this link:<br><a class="forest" href="${escapeHtml(words.button.href)}" target="_blank" style="color:${forest};text-decoration:underline;">${escapeHtml(words.button.href)}</a>`,
            'stone'
          )
        ]
      : []),
    ...(words.note
      ? [
          row(
            `padding:22px 0 0;font-size:15px;line-height:23px;color:${stone};`,
            rich(words.note),
            'stone'
          )
        ]
      : [])
  ].join('\n')

  const settings = words.settings
    ? `<div style="padding-top:8px;"><a class="forest" href="${escapeHtml(words.settings)}" target="_blank" style="color:${forest};text-decoration:underline;">Turn these emails off</a></div>`
    : ''

  const html = `<!DOCTYPE html>
<html lang="en" dir="ltr" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no, url=no">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light only">
<title>${escapeHtml(subject)}</title>
<!--[if mso]>
<noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript>
<style>table,td,div,p,a,span{font-family:Arial,Helvetica,sans-serif !important}</style>
<![endif]-->
<!--[if !mso]><!-->
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Urbanist:wght@400;700&amp;display=swap">
<!--<![endif]-->
<style>
:root{color-scheme:light only;supported-color-schemes:light only}
body,table,td,a{-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}
table,td{mso-table-lspace:0pt;mso-table-rspace:0pt}
img{-ms-interpolation-mode:bicubic}
a[x-apple-data-detectors]{color:inherit !important;text-decoration:none !important}
@media only screen and (max-width:620px){
.outer{padding:0 0 32px !important}
.card{border-radius:0 !important}
.pad{padding:30px 24px 36px !important}
.top{padding:18px 24px !important}
.foot{padding:22px 24px 0 !important}
.h1{font-size:32px !important;line-height:36px !important}
.btn-t{width:100% !important}
.btn-a{display:block !important;padding-left:12px !important;padding-right:12px !important}
}
@media (prefers-color-scheme:dark){
.bg{background-color:${page} !important}
.white{background-color:#FFFFFF !important}
.ink{color:${ink} !important}
.soft{color:${soft} !important}
.stone{color:${stone} !important}
.forest{color:${forest} !important}
}
[data-ogsc] .ink{color:${ink} !important}
[data-ogsc] .soft{color:${soft} !important}
[data-ogsc] .stone{color:${stone} !important}
[data-ogsc] .forest{color:${forest} !important}
</style>
</head>
<body class="bg" style="margin:0;padding:0;width:100%;background-color:${page};">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;color:${page};">${escapeHtml(oneLine(plain(words.preheader)))}${'&#847;&zwnj;&nbsp;'.repeat(40)}</div>
<table role="presentation" class="bg" width="100%" border="0" cellpadding="0" cellspacing="0" bgcolor="${page}" style="background-color:${page};"><tr><td class="outer" align="center" style="padding:32px 16px 40px;">
<!--[if mso]><table role="presentation" width="600" align="center" border="0" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
<table role="presentation" class="card" width="100%" border="0" cellpadding="0" cellspacing="0" style="max-width:600px;border-radius:12px;overflow:hidden;border-collapse:separate;">
<tr><td bgcolor="#FFFFFF" class="white top" style="background-color:#FFFFFF;padding:22px 44px;">
<table role="presentation" border="0" cellpadding="0" cellspacing="0"><tr><td valign="middle" style="padding:0 10px 0 0;"><img src="${base}/email-previews/img/mark.png" width="34" height="34" alt="" style="display:block;border:0;width:34px;height:34px;"></td><td valign="middle" class="ink" style="font-family:${font};font-size:22px;line-height:34px;font-weight:700;letter-spacing:-0.4px;color:${ink};">GROS</td></tr></table>
</td></tr>
<tr><td bgcolor="${color}" style="background-color:${color};padding:0;font-size:0;line-height:0;"><img src="${picture}" width="600" alt="GROS" style="display:block;border:0;width:100%;max-width:600px;height:auto;font-family:${font};font-size:16px;line-height:24px;color:${altColor};"></td></tr>
<tr><td bgcolor="#FFFFFF" class="white pad" style="background-color:#FFFFFF;padding:36px 44px 44px;">
<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0">
${rows}
</table>
</td></tr>
</table>
<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="max-width:600px;"><tr><td class="stone foot" style="padding:24px 44px 0;font-family:${font};font-size:14px;line-height:21px;color:${stone};">
${escapeHtml(words.reason)}<br>GROS by Grey Retention, Grey Ecom Marketing LLC
${settings}</td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body>
</html>`

  const text = [
    plain(words.title),
    ...words.body.map(plain),
    ...(words.quote ? [`"${words.quote}"`] : []),
    ...(words.steps ?? []).map(
      (s, n) => `${n + 1}. ${plain(s.title)}\n${plain(s.text)}`
    ),
    ...(words.button ? [`${words.button.label}: ${words.button.href}`] : []),
    ...(words.note ? [plain(words.note)] : []),
    words.reason,
    'GROS by Grey Retention, Grey Ecom Marketing LLC',
    ...(words.settings ? [`Turn these emails off: ${words.settings}`] : [])
  ].join('\n\n')

  return { subject, html, text }
}
