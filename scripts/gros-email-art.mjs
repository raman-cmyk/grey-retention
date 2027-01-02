/**
 * EMAIL-SET-001: draws the picture at the top of each email GROS itself
 * sends, from the same crew the website uses. Run after changing a scene:
 *   node scripts/gros-email-art.mjs
 * One PNG per email in public/email-previews/img, 1200 by 464 (shown at
 * half that). Mail apps show no SVG, so the emails use these.
 */
import { mkdirSync } from 'node:fs'
import sharp from 'sharp'

const out = new URL('../public/email-previews/img/', import.meta.url).pathname
const ink = '#0F1410'
const forest = '#14401F'
const lime = '#B9F26C'
const soft = '#E3F8C4'
const sky = '#CFE6FF'
const peach = '#FFD3B6'
const white = '#FFFFFF'
const line = `stroke="${ink}" stroke-linecap="round" stroke-linejoin="round"`

const eyes = (l, r, y) =>
  `<circle cx="${l}" cy="${y}" r="4.5" fill="${ink}"/><circle cx="${r}" cy="${y}" r="4.5" fill="${ink}"/><circle cx="${l + 1.6}" cy="${y - 1.6}" r="1.4" fill="${white}"/><circle cx="${r + 1.6}" cy="${y - 1.6}" r="1.4" fill="${white}"/>`

/** Scout, the envelope, with its arm paths; light limbs on a dark band. */
const scout = ({
  left = 'M23 68l-10 7',
  right = 'M97 68l11-12',
  limbs = ink
} = {}) =>
  `<path d="M47 94v11h-6M73 94v11h6${left}${right}" stroke="${limbs}" stroke-linecap="round" stroke-linejoin="round" stroke-width="4"/>
  <rect x="22" y="34" width="76" height="60" rx="14" fill="${white}" ${line} stroke-width="3"/>
  <path d="M25 40c0-3 3-5 6-5h58c3 0 6 2 6 5L64 65a6 6 0 0 1-8 0Z" fill="${lime}" ${line} stroke-width="3"/>
  ${eyes(48, 72, 77)}<ellipse cx="38" cy="84" rx="4" ry="2.5" fill="${peach}"/><ellipse cx="82" cy="84" rx="4" ry="2.5" fill="${peach}"/>
  <path d="M55 83q5 5 10 0" ${line} stroke-width="2.5"/>`
const finder = `<path d="M49 90v15h-6M69 90v15h6" ${line} stroke-width="4"/><path d="M85 81l16 18" stroke="${forest}" stroke-width="9" stroke-linecap="round"/>
  <circle cx="58" cy="56" r="36" fill="${white}" ${line} stroke-width="3"/><circle cx="58" cy="56" r="27" fill="${sky}"/>
  ${eyes(48, 68, 57)}<path d="M53 65q5 5 10 0" ${line} stroke-width="2.5"/>`
const planner = `<path d="M46 96v9h-6M74 96v9h6" ${line} stroke-width="4"/><path d="M24 66l-10 7M96 66l11-11" ${line} stroke-width="4"/>
  <rect x="24" y="28" width="72" height="68" rx="14" fill="${white}" ${line} stroke-width="3"/><path d="M24 50v-8a14 14 0 0 1 14-14h44a14 14 0 0 1 14 14v8Z" fill="${forest}" ${line} stroke-width="3"/>
  <path d="M44 21v13M76 21v13" ${line} stroke-width="4"/>${eyes(48, 72, 64)}<path d="M55 71q5 4 10 0" ${line} stroke-width="2.5"/>
  <rect x="35" y="80" width="13" height="9" rx="3" fill="${lime}"/><rect x="53.5" y="80" width="13" height="9" rx="3" fill="#E3E6DE"/><rect x="72" y="80" width="13" height="9" rx="3" fill="#E3E6DE"/>`
const writer = `<g transform="rotate(8 60 60)"><path d="M42 62l-12 7M78 62l12-9" ${line} stroke-width="4"/>
  <path d="M42 84V34a12 12 0 0 1 12-12h12a12 12 0 0 1 12 12v50Z" fill="${peach}" ${line} stroke-width="3"/><path d="M42 38v-4a12 12 0 0 1 12-12h12a12 12 0 0 1 12 12v4Z" fill="${lime}" ${line} stroke-width="3"/>
  <path d="M42 84h36L60 108Z" fill="${white}" ${line} stroke-width="3"/><path d="M54.8 101h10.4L60 108Z" fill="${ink}"/>${eyes(52, 68, 58)}<path d="M55.5 66q4.5 4 9 0" ${line} stroke-width="2.5"/></g>`
const robot = (mouth = 'M54 53h12') =>
  `<path d="M60 22V13" ${line} stroke-width="3"/><circle cx="60" cy="10" r="4.5" fill="${lime}" ${line} stroke-width="2.5"/>
  <rect x="40" y="86" width="40" height="20" rx="7" fill="${forest}" ${line} stroke-width="3"/><rect x="15" y="64" width="13" height="19" rx="5.5" fill="${white}" ${line} stroke-width="3"/><rect x="92" y="64" width="13" height="19" rx="5.5" fill="${white}" ${line} stroke-width="3"/>
  <rect x="28" y="59" width="64" height="30" rx="9" fill="${lime}" ${line} stroke-width="3"/><circle cx="47" cy="74" r="3.2" fill="${forest}"/><circle cx="60" cy="74" r="3.2" fill="${forest}"/><circle cx="73" cy="74" r="3.2" fill="${forest}"/>
  <rect x="36" y="22" width="48" height="39" rx="12" fill="${white}" ${line} stroke-width="3"/><rect x="46" y="34" width="9" height="12" rx="4" fill="${ink}"/><rect x="65" y="34" width="9" height="12" rx="4" fill="${ink}"/><path d="${mouth}" ${line} stroke-width="2.5"/>`
const plane = `<path d="M8 84h16M14 96h12M22 72h8" stroke="${forest}" stroke-width="3" stroke-linecap="round"/><path d="M18 56 106 20 80 100 58 72Z" fill="${white}" ${line} stroke-width="3"/>
  <path d="M58 72 106 20 80 100Z" fill="${soft}" ${line} stroke-width="3"/><path d="M58 72v25l11-13Z" fill="${lime}" ${line} stroke-width="3"/>${eyes(50, 65, 51)}<path d="M58 59q5 1 8-4" ${line} stroke-width="2.5"/>`

/** A drawing of the 120 by 120 crew, its feet on the ground. */
const at = (x, size, drawing, lift = 0) =>
  `<g transform="translate(${x} ${ground - (107 / 120) * size - lift}) scale(${size / 120})">${drawing}</g>`
const ground = 200
const shape = (d, fill, width = 3.5) =>
  `<path d="${d}" fill="${fill}" ${line} stroke-width="${width}"/>`
const box = (x, y, w, h, r, fill, width = 3.5) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${line} stroke-width="${width}"/>`
const tick = (x, y, s, color = ink, width = 9) =>
  `<path d="M${x - s} ${y}l${s * 0.7} ${s * 0.7} ${s * 1.3}-${s * 1.4}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`
const bar = (x, y, w, fill = '#E3E6DE', h = 7) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="${fill}"/>`
const letter = (x, y, w, fill = white) => {
  const h = w * 0.68
  return `${box(x, y, w, h, 6, fill)}<path d="M${x + 3} ${y + 5}l${w / 2 - 3} ${h * 0.5} ${w / 2 - 3}-${h * 0.5}" fill="none" ${line} stroke-width="3.5"/>`
}
const coin = (x, y) =>
  `<path d="M${x - 30} ${y}v12c0 6 13 11 30 11s30-5 30-11v-12" fill="${lime}" ${line} stroke-width="3.5"/><ellipse cx="${x}" cy="${y}" rx="30" ry="11" fill="${soft}" ${line} stroke-width="3.5"/>`

/** Each scene: the band's color, the ground's color, and what stands on it. */
const scenes = {
  confirm: [
    sky,
    at(150, 168, scout({ right: 'M97 68l22-14' })) +
      `<circle cx="372" cy="98" r="58" fill="${lime}" ${line} stroke-width="4"/>` +
      tick(372, 102, 27, forest, 13)
  ],
  reset: [
    lime,
    at(128, 168, scout({ right: 'M97 70l20-6' })) +
      `<g transform="rotate(-14 380 110)"><circle cx="330" cy="110" r="38" fill="${white}" ${line} stroke-width="4"/><circle cx="330" cy="110" r="14" fill="${lime}" ${line} stroke-width="4"/>${shape('M367 101h112v18h-14v20h-16v-20h-14v14h-16v-14h-52z', white, 4)}</g>`
  ],
  'change-email': [
    peach,
    letter(84, 90, 132) +
      `<path d="M240 136h98M318 114l22 22-22 22" fill="none" ${line} stroke-width="8"/>` +
      at(364, 168, scout())
  ],
  'email-changed': [
    sky,
    at(112, 168, scout({ right: 'M97 70l18-4' })) +
      letter(310, 72, 168) +
      `<circle cx="478" cy="80" r="28" fill="${lime}" ${line} stroke-width="4"/>` +
      tick(478, 82, 12, forest, 7)
  ],
  'password-changed': [
    forest,
    at(132, 168, scout({ right: 'M97 70l20-4', limbs: soft })) +
      `<path d="M352 104V76a36 36 0 0 1 72 0v28" fill="none" stroke="${ink}" stroke-width="22"/><path d="M352 104V76a36 36 0 0 1 72 0v28" fill="none" stroke="${white}" stroke-width="14"/>` +
      box(326, 100, 124, 100, 14, lime, 4) +
      tick(388, 152, 24, forest, 12)
  ],
  'team-invite': [
    lime,
    at(58, 132, robot()) +
      at(178, 168, scout({ right: 'M97 68l14-10' })) +
      `<rect x="372" y="86" width="100" height="80" rx="18" fill="none" stroke="${forest}" stroke-width="4" stroke-dasharray="11 10"/><path d="M402 168v27h-8M442 168v27h8" fill="none" stroke="${forest}" stroke-width="4" stroke-dasharray="9 8"/><path d="M422 108v36M404 126h36" stroke="${forest}" stroke-width="7" stroke-linecap="round"/>`
  ],
  'admin-invite': [
    forest,
    at(126, 168, scout({ right: 'M97 68l20-8', limbs: soft })) +
      shape(
        'M390 48c20 15 40 20 60 20 0 60-14 102-60 130-46-28-60-70-60-130 20 0 40-5 60-20z',
        lime,
        4
      ) +
      tick(390, 124, 26, forest, 12)
  ],
  welcome: [
    lime,
    at(8, 104, finder) +
      at(98, 108, planner) +
      at(198, 168, scout()) +
      at(350, 112, writer) +
      at(432, 112, robot('M54 52q6 4 12 0')) +
      `<g transform="translate(440 6) scale(.62)">${plane}</g>`
  ],
  'plan-ready': [
    sky,
    at(66, 168, planner) +
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
        .map((n) => {
          const x = 250 + (n % 5) * 60
          const y = 78 + Math.floor(n / 5) * 62
          return (
            box(x, y, 50, 52, 7, [1, 3, 5, 9].includes(n) ? lime : white, 3) +
            ([1, 3, 5, 9].includes(n)
              ? `<path d="M${x + 12} ${y + 18}h26v18h-26zl13 10 13-10" fill="${white}" ${line} stroke-width="2.6"/>`
              : '')
          )
        })
        .join('')
  ],
  'drafts-ready': [
    peach,
    at(60, 168, writer) +
      [
        [236, 24, lime],
        [352, 8, sky],
        [468, 32, soft]
      ]
        .map(
          ([x, d, c]) =>
            box(x, 40 + d, 100, 160 - d, 8, white) +
            `<rect x="${x + 11}" y="${52 + d}" width="78" height="52" rx="3" fill="${c}"/>` +
            bar(x + 11, 113 + d, 62, ink) +
            bar(x + 11, 127 + d, 78) +
            `<rect x="${x + 11}" y="${146 + d}" width="42" height="14" rx="3" fill="${forest}"/>`
        )
        .join('')
  ],
  'results-in': [
    lime,
    [
      [72, 46, white],
      [150, 78, white],
      [228, 62, white],
      [306, 112, forest]
    ]
      .map(([x, h, c]) => box(x, ground - h, 58, h, 6, c))
      .join('') + at(384, 156, scout({ left: 'M23 68l-14-12' }))
  ],
  'popup-alert': [
    peach,
    box(66, 46, 262, 154, 10, white) +
      `<path d="M66 72h262" ${line} stroke-width="3.5"/><circle cx="84" cy="59" r="4" fill="${ink}"/><circle cx="98" cy="59" r="4" fill="${ink}"/>` +
      bar(86, 90, 90) +
      bar(86, 104, 60) +
      box(138, 92, 120, 84, 8, lime) +
      `<path d="M198 110v26" ${line} stroke-width="9"/><circle cx="198" cy="155" r="5.5" fill="${ink}"/>` +
      at(364, 164, finder)
  ],
  'need-stopped': [
    sky,
    at(72, 166, robot('M54 54q6-5 12 0')) +
      `<path d="M232 166h34q24 0 24-26t24-26h10" fill="none" ${line} stroke-width="6"/>` +
      box(322, 92, 50, 44, 8, white, 4) +
      `<path d="M374 104h18M374 124h18" ${line} stroke-width="6"/>` +
      shape('M440 92h34a8 8 0 0 1 8 8v28a8 8 0 0 1-8 8h-34z', lime, 4) +
      `<path d="M482 114h60" ${line} stroke-width="6"/><path d="M406 84l5-16M418 88l12-12M406 144l5 16M418 140l12 12" stroke="${forest}" stroke-width="4" stroke-linecap="round"/>`
  ],
  credits: [
    forest,
    at(112, 168, scout({ right: 'M97 68l16-8', limbs: soft })) +
      [0, 1].map((n) => coin(330, 176 - n * 22)).join('') +
      [0, 1, 2, 3, 4].map((n) => coin(404, 176 - n * 22)).join('') +
      coin(478, 176)
  ],
  'support-answer': [
    sky,
    at(90, 168, scout({ right: 'M97 68l14-12' })) +
      shape(
        'M276 44h212a12 12 0 0 1 12 12v84a12 12 0 0 1-12 12H300l-34 26 6-34a12 12 0 0 1-8-12V56a12 12 0 0 1 12-12z',
        white,
        4
      ) +
      bar(290, 70, 120, ink, 9) +
      bar(290, 92, 176, '#E3E6DE', 9) +
      bar(290, 114, 140, '#E3E6DE', 9)
  ],
  'new-message': [
    lime,
    letter(90, 112, 124) +
      letter(132, 64, 148) +
      `<circle cx="280" cy="68" r="20" fill="${peach}" ${line} stroke-width="4"/><path d="M280 58v10" ${line} stroke-width="5"/><circle cx="280" cy="78" r="3.2" fill="${ink}"/>` +
      at(342, 168, robot('M54 52q6 4 12 0'))
  ]
}

mkdirSync(out, { recursive: true })
for (const [name, [back, drawing]] of Object.entries(scenes)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="464" viewBox="0 0 600 232" fill="none"><rect width="600" height="232" fill="${back}"/><path d="M0 ${ground}h600" stroke="${back === forest ? lime : ink}" stroke-width="3.5"/>${drawing}</svg>`
  await sharp(Buffer.from(svg))
    .png({ palette: true, quality: 90, effort: 10 })
    .toFile(`${out}${name}.png`)
}
