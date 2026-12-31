import type { SplitStyleOptions, TemplateSchema } from '../compile'
import type { SplitStyle } from './split'
import { icons, type Icon } from './library-icons'

/**
 * POP-LIB-050: the popups kept from the owner's 100 concepts, in his layout
 * (`../split`). Kept: a game that ends in one or a few taps, a quiz whose
 * answers a flow can use, an offer that needs nothing GROS does not have.
 * Left out: anything that would tell shoppers something untrue (an invented
 * count, a timer that ends nothing, a "bigger prize" that is the same one)
 * or that needs points, referrals or a prize draw.
 *
 * Every game gives the store's one offer, whatever the visitor picks, so no
 * style says that a pick or a skill changes it.
 *
 * Equal to the migration's seed (`../seed.test.ts`).
 */

export const value =
  '<b class="pz-value">10%</b> <span class="pz-off">Off</span>'
const colors: TemplateSchema['colors'] = [
  { literal: '#dd1d1d', slot: 'primary' },
  { literal: '#ffffff', slot: 'onPrimary' }
]
const texts: TemplateSchema['texts'] = [
  { className: 'pz-value', slot: 'offerValue' },
  { className: 'pz-off', slot: 'offerSuffix' }
]

export const accent = 'var(--gp-accent)'
export const tint = (n: number) =>
  `color-mix(in srgb, var(--gp-accent) ${n}%, transparent)`
export const paint = (icon: Icon) =>
  `--pz-a: url(data:image/webp;base64,${icons[icon]}); background: ${accent}; -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat;`

/** The reward, small, popping out of whatever was picked. */
export const win = `.pz-win { position: absolute; left: 50%; top: 50%; z-index: 3; width: max-content; min-width: 84px; max-width: 150px; padding: 10px 12px; border-radius: 12px; box-shadow: 0 0 0 4px var(--gp-surface); background: #dd1d1d; color: #ffffff; font-size: 14px; font-weight: 700; line-height: 1.1; text-align: center; transform: translate(-50%, -50%) scale(0); transition: transform .45s cubic-bezier(.3,1.5,.5,1) .35s; }
.pz-value { display: block; font-size: 22px; font-weight: 800; overflow-wrap: anywhere; }
:target > .pz-win { transform: translate(-50%, -50%) scale(1); }`

export const choice = `.pz-set { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px; }
.pz-card { position: relative; flex: none; }
.pz-card a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; transition: opacity .3s; }
.pz-in:target { z-index: 4; }
.pz-art { position: absolute; inset: 0; transition: transform .4s, opacity .3s .15s; }
.pz-card:hover .pz-art { transform: translateY(-5px); }
.gros-root.gros-revealed .pz-in:not(:target) { opacity: .3; }`

/** How the picked thing opens. */
export const opens = {
  pop: '.pz-in:target .pz-art { transform: scale(1.35); opacity: 0; }',
  shake:
    '@keyframes pz-shake { 20% { transform: rotate(-11deg); } 40% { transform: rotate(10deg); } 60% { transform: rotate(-8deg); } 80% { transform: rotate(5deg); } }\n.pz-in:target .pz-art { animation: pz-shake .5s; opacity: .25; transition-delay: .45s; }',
  lift: '.pz-in:target .pz-art { transform: translateY(-28px) rotate(-7deg); }\n.pz-in:target > .pz-win { top: 72%; }',
  swing:
    '.pz-in { perspective: 500px; }\n.pz-in:target .pz-art { transform: rotateY(-78deg); transform-origin: left; }'
}

export function style(
  n: number,
  slug: string,
  title: string,
  description: string,
  category: string,
  tags: string[],
  html: string,
  css: string,
  copy: { heading: string; body: string; next?: string },
  extra: SplitStyleOptions & { reward?: boolean } = {}
): SplitStyle {
  const { reward = html.includes('pz-value'), ...options } = extra
  return {
    id: `c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e${String(200 + n).padStart(4, '0')}`,
    slug,
    title,
    description,
    category,
    tags: [...tags, 'photo'],
    html,
    css,
    schema: {
      colors: colors.filter((c) => css.includes(c.literal)),
      texts: reward ? texts : [],
      nextClass: null,
      layout: 'split',
      copy: {
        heading: copy.heading,
        body: copy.body,
        ...(copy.next ? { nextLabel: copy.next } : {})
      },
      ...options
    }
  }
}

/** Pick one of a few things that all look alike. */
export function pickOne(
  n: number,
  slug: string,
  title: string,
  description: string,
  icon: Icon,
  count: number,
  size: [number, number],
  open: keyof typeof opens,
  copy: { heading: string; body: string; next: string },
  more: { css?: string; label?: (i: number) => string } = {}
) {
  const cards = Array.from(
    { length: count },
    (_, i) => `  <div class="pz-card">
    <a href="#pz-${i + 1}"></a>
    <div class="pz-in" id="pz-${i + 1}">
      <span class="pz-art"></span>${more.label ? `<span class="pz-label">${more.label(i)}</span>` : ''}
      <span class="pz-win">${value}</span>
    </div>
  </div>`
  ).join('\n')
  return style(
    n,
    slug,
    title,
    description,
    'Game',
    ['game', 'pick one', 'welcome offer'],
    `<div class="pz-set">\n${cards}\n</div>`,
    `${choice}
.pz-card { width: ${size[0]}px; height: ${size[1]}px; }
.pz-art { ${paint(icon)} }
${opens[open]}
${win}${more.css ? `\n${more.css}` : ''}`,
    copy,
    { playMs: 1600 }
  )
}

/** One thing to play: a wheel, a machine, a panel. */
export const played = (inside: string) => `<div class="pz-one">
  <div class="pz-play">
    <a href="#pz-1"></a>
    <div class="pz-in" id="pz-1">
${inside}
    </div>
  </div>
</div>`
export const one = (
  w: number,
  h: number
) => `.pz-one { display: flex; justify-content: center; }
.pz-play { position: relative; width: ${w}px; height: ${h}px; max-width: 100%; cursor: pointer; }
.pz-play a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; }`

const wheel = style(
  1,
  'spin-to-win',
  'Spin to win',
  'One tap spins the wheel. The most used popup game there is.',
  'Game',
  ['game', 'wheel', 'spin', 'welcome offer'],
  played(`      <div class="pz-wheel">
${Array.from({ length: 8 }, (_, i) => `        <span class="pz-slice">${i % 2 ? '★' : '?'}</span>`).join('\n')}
      </div>
      <span class="pz-pin"></span>
      <span class="pz-hub"></span>
      <span class="pz-win">${value}</span>`),
  `${one(210, 210)}
.pz-wheel { position: absolute; inset: 0; border-radius: 50%; border: 6px solid ${accent}; background: repeating-conic-gradient(from -22.5deg, ${accent} 0 45deg, ${tint(18)} 45deg 90deg); transition: transform 3s cubic-bezier(.12,.75,.1,1); }
.pz-slice { position: absolute; left: 50%; top: 50%; width: 30px; height: 30px; margin: -15px; font-size: 24px; line-height: 30px; font-weight: 800; text-align: center; color: ${accent}; transform: rotate(var(--r)) translateY(-70px); }
.pz-slice:nth-child(odd) { color: var(--gp-surface); }
${Array.from({ length: 8 }, (_, i) => `.pz-slice:nth-child(${i + 1}) { --r: ${i * 45}deg; }`).join('\n')}
.pz-pin { position: absolute; left: 50%; top: -9px; z-index: 2; margin-left: -13px; border: 13px solid transparent; border-top: 24px solid var(--gp-text); border-bottom: 0; }
.pz-hub { position: absolute; left: 50%; top: 50%; width: 40px; height: 40px; margin: -20px; border-radius: 50%; background: var(--gp-surface); border: 5px solid ${accent}; }
.pz-in:target .pz-wheel { transform: rotate(1845deg); }
${win}
.pz-in:target > .pz-win { transition-delay: 3s; }`,
  {
    heading: 'Spin to win',
    body: 'Every spin wins. Give it a go',
    next: 'Spin the wheel'
  },
  { playMs: 4300 }
)

const scratch = style(
  2,
  'scratch-card',
  'Scratch card',
  'Rub the panel with a finger to see the reward. Made for phones.',
  'Game',
  ['game', 'scratch', 'welcome offer'],
  played(`      <span class="pz-under">${value}</span>
      <span class="pz-cover"></span>`),
  `${one(290, 140)}
.pz-play { border-radius: 14px; overflow: hidden; border: 2px dashed ${accent}; }
.pz-under { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 8px 14px; background: ${tint(12)}; color: ${accent}; font-size: 20px; font-weight: 700; line-height: 1.1; text-align: center; }
.pz-value { font-size: 42px; font-weight: 800; }
.pz-cover { position: absolute; inset: 0; background: ${accent}; transition: opacity .35s; }
.gros-root.gros-scratching .pz-cover, .pz-in:target .pz-cover { opacity: 0; }`,
  {
    heading: 'Scratch to reveal',
    body: 'Rub the panel. What you see is yours',
    next: 'Reveal it for me'
  },
  { play: 'scratch', playMs: 1500 }
)

const reel = (n: number) =>
  `<span class="pz-reel"><span class="pz-strip pz-s${n}">${Array.from({ length: 10 }, (_, i) => `<i class="pz-sym pz-${['star', 'diamond', 'heart'][(i + n) % 3]}"></i>`).join('')}<i class="pz-sym pz-star"></i></span></span>`
const slots = style(
  3,
  'slot-machine',
  'Slot machine',
  'Three reels, one tap, three stars. A fresh change from the wheel.',
  'Game',
  ['game', 'slot', 'welcome offer'],
  played(`      <div class="pz-box">${[1, 2, 3].map(reel).join('')}</div>
      <span class="pz-win">${value}</span>`),
  `${one(280, 120)}
.pz-box { position: absolute; inset: 0; display: flex; gap: 10px; padding: 14px; border-radius: 18px; background: ${accent}; }
.pz-reel { position: relative; flex: 1; overflow: hidden; border-radius: 10px; background: var(--gp-surface); }
.pz-strip { position: absolute; left: 0; right: 0; top: 0; transition: transform 1.5s cubic-bezier(.2,.8,.2,1); }
.pz-s2 { transition-duration: 2.1s; }
.pz-s3 { transition-duration: 2.7s; }
.pz-sym { display: block; height: 60px; margin: 16px 12px; }
.pz-star { ${paint('star')} }
.pz-diamond { ${paint('diamond')} }
.pz-heart { ${paint('heart')} }
.pz-in:target .pz-strip { transform: translateY(-760px); }
${win}
.pz-in:target > .pz-win { transition-delay: 2.8s; }`,
  {
    heading: 'Hit the jackpot',
    body: 'Three stars and the offer is yours',
    next: 'Pull the lever'
  },
  { playMs: 4100 }
)

const plinko = style(
  4,
  'plinko',
  'Plinko',
  'A ball bounces down through the pegs into a prize.',
  'Game',
  ['game', 'plinko', 'welcome offer'],
  played(`      <div class="pz-board"></div>
      <span class="pz-ball"></span>
      <div class="pz-bins"><i>?</i><i>?</i><i>?</i><i>?</i><i>?</i></div>
      <span class="pz-win">${value}</span>`),
  `${one(250, 190)}
.pz-board { position: absolute; inset: 0 0 36px; background: radial-gradient(circle, ${accent} 4px, transparent 5px) 0 0 / 50px 56px, radial-gradient(circle, ${accent} 4px, transparent 5px) 25px 28px / 50px 56px; }
.pz-ball { position: absolute; left: 116px; top: -4px; width: 18px; height: 18px; border-radius: 50%; background: #dd1d1d; box-shadow: 0 0 0 3px var(--gp-surface); }
.pz-bins { position: absolute; left: 0; right: 0; bottom: 0; display: flex; gap: 4px; }
.pz-bins i { flex: 1; height: 34px; border-radius: 4px 4px 10px 10px; background: ${tint(16)}; color: ${accent}; font-style: normal; font-weight: 800; line-height: 34px; text-align: center; transition: background .2s 2.3s, color .2s 2.3s; }
@keyframes pz-drop { 0% { transform: translate(0,0); } 14% { transform: translate(2px,36px); } 20% { transform: translate(14px,28px); } 32% { transform: translate(26px,64px); } 38% { transform: translate(14px,56px); } 50% { transform: translate(0,92px); } 56% { transform: translate(14px,84px); } 68% { transform: translate(27px,120px); } 74% { transform: translate(40px,112px); } 100% { transform: translate(50px,166px); } }
.pz-in:target .pz-ball { transform: translate(50px,166px); animation: pz-drop 2.3s ease-in; }
.pz-in:target .pz-bins i:nth-child(4) { background: #dd1d1d; color: #ffffff; }
${win}
.pz-in:target > .pz-win { transition-delay: 2.5s; }`,
  {
    heading: 'Drop the ball',
    body: 'Wherever it lands, you win',
    next: 'Drop it'
  },
  { playMs: 3800 }
)

const hold = style(
  5,
  'press-and-hold',
  'Press and hold',
  'Hold for a moment and it unlocks. A tiny first step before the email.',
  'Game',
  ['game', 'hold', 'welcome offer'],
  played(`      <span class="pz-ring"><i class="pz-fill"></i><i class="pz-hand"></i></span>
      <span class="pz-win">${value}</span>`),
  `${one(160, 160)}
.pz-ring { position: absolute; inset: 0; border-radius: 50%; overflow: hidden; border: 5px solid ${accent}; background: ${tint(10)}; }
.pz-fill { position: absolute; left: 0; right: 0; bottom: 0; height: 100%; background: ${tint(55)}; transform: scaleY(0); transform-origin: bottom; transition: transform .3s; }
.gros-root.gros-holding .pz-fill { transform: scaleY(1); transition: transform 1.5s linear; }
.pz-hand { position: absolute; inset: 38px; ${paint('finger')} }
.pz-in:target .pz-fill { transform: scaleY(1); }
.pz-in:target .pz-hand { opacity: 0; }
${win}`,
  {
    heading: 'Hold to unlock',
    body: 'Keep your finger on the circle',
    next: 'Unlock it for me'
  },
  { play: 'hold', playMs: 1500 }
)

const face = (at: string) =>
  at
    .split(' ')
    .map((p) => {
      const [x, y] = p.split(',')
      return `radial-gradient(circle at ${x}% ${y}%, var(--gp-surface) 0 8px, transparent 9px)`
    })
    .join(', ')
const dice = style(
  6,
  'roll-the-dice',
  'Roll the dice',
  'Two dice, one tap, a double six.',
  'Game',
  ['game', 'dice', 'welcome offer'],
  played(`      <span class="pz-die pz-d1"></span><span class="pz-die pz-d2"></span>
      <span class="pz-win">${value}</span>`),
  `${one(230, 120)}
.pz-die { position: absolute; top: 10px; width: 96px; height: 96px; border-radius: 20px; background: ${face('28,28 50,50 72,72')}, ${accent}; }
.pz-d1 { left: 8px; transform: rotate(-9deg); }
.pz-d2 { right: 8px; background: ${face('28,28 72,72')}, ${accent}; transform: rotate(8deg); }
@keyframes pz-roll { 0% { transform: translateY(0) rotate(0); } 30% { transform: translateY(-34px) rotate(200deg); } 60% { transform: translateY(0) rotate(420deg); } 78% { transform: translateY(-12px) rotate(560deg); } 100% { transform: translateY(0) rotate(720deg); } }
.pz-in:target .pz-die { background: ${face('28,24 28,50 28,76 72,24 72,50 72,76')}, ${accent}; transform: none; animation: pz-roll 1.3s; }
${win}
.pz-in:target > .pz-win { transition-delay: 1.4s; }`,
  {
    heading: 'Roll the dice',
    body: 'Every roll wins something',
    next: 'Roll'
  },
  { playMs: 2700 }
)

const gacha = style(
  7,
  'capsule-machine',
  'Capsule machine',
  'Turn the handle and a capsule drops out with the reward.',
  'Game',
  ['game', 'mystery', 'welcome offer'],
  played(`      <span class="pz-dome"></span><span class="pz-base"><i class="pz-knob"></i><i class="pz-hole"></i></span>
      <span class="pz-egg"></span>
      <span class="pz-win">${value}</span>`),
  `${one(170, 200)}
.pz-dome { position: absolute; left: 10px; right: 10px; top: 0; height: 130px; border-radius: 75px 75px 12px 12px; border: 5px solid ${accent}; background: radial-gradient(circle at 24% 78%, ${accent} 0 17px, transparent 18px), radial-gradient(circle at 55% 82%, ${tint(55)} 0 17px, transparent 18px), radial-gradient(circle at 82% 74%, ${accent} 0 17px, transparent 18px), radial-gradient(circle at 38% 52%, ${tint(55)} 0 17px, transparent 18px), radial-gradient(circle at 68% 48%, ${accent} 0 17px, transparent 18px), ${tint(10)}; }
.pz-base { position: absolute; left: 0; right: 0; bottom: 0; height: 74px; border-radius: 12px; background: ${accent}; }
.pz-knob { position: absolute; left: 26px; top: 16px; width: 42px; height: 42px; border-radius: 50%; background: linear-gradient(${accent}, ${accent}) center / 32px 8px no-repeat, var(--gp-surface); transition: transform .7s; }
.pz-hole { position: absolute; right: 24px; top: 22px; width: 44px; height: 40px; border-radius: 22px 22px 6px 6px; background: var(--gp-surface); }
.pz-egg { position: absolute; right: 30px; bottom: 14px; width: 32px; height: 32px; border-radius: 50%; border: 2px solid var(--gp-text); background: linear-gradient(#dd1d1d 50%, #ffffff 50%); transform: scale(0); transition: transform .4s cubic-bezier(.3,1.6,.5,1) .7s; }
.pz-in:target .pz-knob { transform: rotate(360deg); }
.pz-in:target .pz-egg { transform: scale(1); }
${win}
.pz-in:target > .pz-win { transition-delay: 1.2s; }`,
  {
    heading: 'One turn, one prize',
    body: 'Turn the handle and see what drops',
    next: 'Turn the handle'
  },
  { playMs: 2500 }
)

const eight = style(
  8,
  'magic-ball',
  'Magic ball',
  'Shake the ball for an answer. It is always a good one.',
  'Game',
  ['game', 'mystery', 'welcome offer'],
  played(
    `      <span class="pz-ball"><i class="pz-eight">8</i><i class="pz-answer"><span>${value}</span></i></span>`
  ),
  `${one(190, 190)}
.pz-ball { position: absolute; inset: 0; border-radius: 50%; background: radial-gradient(circle at 32% 26%, #6b6b6b 0, #1c1c1c 38%, #050505 100%); box-shadow: 0 0 0 4px ${accent}; }
.pz-eight, .pz-answer { position: absolute; left: 50%; top: 50%; width: 104px; height: 104px; margin: -52px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-style: normal; text-align: center; transition: opacity .4s .9s; }
.pz-eight { background: #fafafa; color: #111111; font-size: 60px; font-weight: 800; line-height: 1; }
.pz-answer { background: #dd1d1d; color: #ffffff; font-size: 15px; font-weight: 700; line-height: 1.1; opacity: 0; }
.pz-value { display: block; font-size: 24px; font-weight: 800; }
@keyframes pz-shake { 10%, 50% { transform: translate(-12px,4px) rotate(-8deg); } 30%, 70% { transform: translate(12px,-4px) rotate(8deg); } 90% { transform: translate(-4px,0); } }
.pz-in:target .pz-ball { animation: pz-shake .9s; }
.pz-in:target .pz-eight { opacity: 0; }
.pz-in:target .pz-answer { opacity: 1; }`,
  {
    heading: 'Is today your day?',
    body: 'Ask the ball. Tap to shake it',
    next: 'Shake it'
  },
  { playMs: 2600 }
)

/** Three picks of many: each picked one pops, the last holds the reward. */
export const three = (
  count: number,
  label: (i: number) => string,
  picks: readonly number[] = [1, 2, 3]
) =>
  `<div class="pz-set">\n${Array.from(
    { length: count },
    (_, i) => `  <div class="pz-card">
    ${picks.map((s) => `<a href="#pz-${i + 1}-${s}"></a>`).join('')}
    ${picks.map((s) => `<div class="pz-in" id="pz-${i + 1}-${s}">`).join('')}
      <span class="pz-art">${label(i)}</span>
      <span class="pz-win">${value}</span>
    ${picks.map(() => '</div>').join('')}
  </div>`
  ).join('\n')}\n</div>`
export const threeCss = `${choice}
.gros-root.gros-revealed .pz-in:not(:target) { opacity: 1; }
.pz-win { visibility: hidden; }
[id$="-3"]:target > .pz-win { visibility: visible; }`

const bubbles = style(
  9,
  'bubble-wrap',
  'Bubble wrap',
  'Pop any three bubbles. Nobody can leave bubble wrap alone.',
  'Game',
  ['game', 'welcome offer'],
  three(12, () => ''),
  `${win}
${threeCss}
.pz-set { display: grid; grid-template-columns: repeat(6, 46px); gap: 8px; }
.pz-card { width: 46px; height: 46px; }
.pz-art { border-radius: 50%; background: radial-gradient(circle at 34% 28%, var(--gp-surface) 0 5px, transparent 9px), ${tint(45)}; box-shadow: inset 0 -5px 9px ${tint(70)}; }
.pz-in:target .pz-art { transform: scale(.82); background: transparent; box-shadow: inset 0 0 0 2px ${tint(60)}; }`,
  { heading: 'Pop 3 bubbles', body: 'Any three will do', next: 'Pop one' },
  { playMs: 1500 }
)

const balls = style(
  10,
  'lucky-draw',
  'Lucky draw',
  'Pick three numbered balls and the draw is yours.',
  'Game',
  ['game', 'lottery', 'welcome offer'],
  three(9, (i) => String(i + 1)),
  `${win}
${threeCss}
.pz-set { width: 310px; max-width: 100%; margin: 0 auto; gap: 10px; }
.pz-card { width: 52px; height: 52px; }
.pz-art { border-radius: 50%; border: 3px solid ${accent}; color: ${accent}; font-size: 22px; font-weight: 800; line-height: 46px; text-align: center; }
.pz-in:target .pz-art { background: #dd1d1d; border-color: #dd1d1d; color: #ffffff; transform: scale(1.08); }`,
  {
    heading: 'Pick 3 lucky balls',
    body: 'Your three numbers win',
    next: 'Pick one for me'
  },
  { playMs: 1500 }
)

const games: SplitStyle[] = [
  pickOne(
    11,
    'pick-a-gift',
    'Pick a gift',
    'Three boxes, one tap. Works all year and best around holidays.',
    'gift',
    3,
    [96, 104],
    'shake',
    {
      heading: 'Pick a gift',
      body: 'There is something in every box',
      next: 'Open one for me'
    }
  ),
  pickOne(
    12,
    'pick-an-envelope',
    'Pick an envelope',
    'A quiet, grown-up version of the gift box.',
    'envelope',
    3,
    [104, 92],
    'lift',
    {
      heading: 'One is for you',
      body: 'Open an envelope and see what is inside',
      next: 'Open one for me'
    }
  ),
  pickOne(
    13,
    'piggy-bank',
    'Break the piggy bank',
    'Savings, said without words. Good for value brands.',
    'piggy',
    3,
    [104, 100],
    'shake',
    {
      heading: 'Break the bank',
      body: 'Pick a piggy. The savings are yours',
      next: 'Break one for me'
    }
  ),
  pickOne(
    14,
    'choose-a-door',
    'Choose a door',
    'Three doors and a little suspense.',
    'door',
    3,
    [84, 126],
    'swing',
    {
      heading: 'Choose a door',
      body: 'Something good is behind every one',
      next: 'Open one for me'
    },
    {
      css: `.pz-in { background: ${tint(16)}; border-radius: 16px 16px 0 0; }`
    }
  ),
  pickOne(
    15,
    'treasure-chest',
    'Treasure chest',
    'Loot for gaming, sport and outdoor stores.',
    'chest',
    3,
    [104, 96],
    'shake',
    {
      heading: 'Open a chest',
      body: 'Pick one and keep the loot',
      next: 'Open one for me'
    }
  ),
  pickOne(
    16,
    'fortune-cookie',
    'Fortune cookie',
    'Crack one open. Sweet for food and gift stores.',
    'cookie',
    3,
    [104, 96],
    'shake',
    {
      heading: 'Crack a cookie',
      body: 'Your fortune looks good today',
      next: 'Crack one for me'
    }
  ),
  pickOne(
    17,
    'break-the-egg',
    'Break the egg',
    'Made for Easter, fine all spring.',
    'egg',
    4,
    [74, 96],
    'shake',
    {
      heading: 'Crack an egg',
      body: 'A surprise is hiding inside',
      next: 'Crack one for me'
    }
  ),
  pickOne(
    18,
    'pop-a-balloon',
    'Pop a balloon',
    'Birthdays, launches and kids’ stores.',
    'balloon',
    4,
    [76, 112],
    'pop',
    {
      heading: 'Pop a balloon',
      body: 'There is a treat in every one',
      next: 'Pop one for me'
    },
    {
      css: `@keyframes pz-float { 50% { transform: translateY(-9px); } }
.pz-in { animation: pz-float 3.4s ease-in-out infinite; }
.pz-in:target { animation: none; }
.pz-card:nth-child(even) { margin-top: 24px; }
.pz-card:nth-child(even) .pz-in { animation-delay: -1.6s; }
.pz-art { -webkit-mask-size: auto 100%; mask-size: auto 100%; }`
    }
  ),
  pickOne(
    19,
    'wish-on-a-star',
    'Wish on a star',
    'Calm and pretty. Good for beauty and jewellery.',
    'star',
    5,
    [62, 62],
    'pop',
    {
      heading: 'Make a wish',
      body: 'Tap the star you like best',
      next: 'Pick one for me'
    },
    {
      css: `.pz-set { gap: 10px; padding: 8px 0 20px; }
.pz-card:nth-child(1), .pz-card:nth-child(5) { width: 44px; height: 44px; margin-top: 46px; }
.pz-card:nth-child(3) { width: 82px; height: 82px; margin-top: -8px; }`
    }
  ),
  pickOne(
    20,
    'lucky-clover',
    'Lucky clover',
    'Pick a clover and get lucky.',
    'clover',
    6,
    [76, 80],
    'pop',
    {
      heading: 'Feeling lucky?',
      body: 'Every clover here has four leaves',
      next: 'Pick one for me'
    },
    { css: '.pz-set { max-width: 290px; margin: 0 auto; gap: 10px 16px; }' }
  ),
  pickOne(
    21,
    'golden-ticket',
    'Golden ticket',
    'Unwrap a bar and find the ticket. Fun for food and gifts.',
    'bar',
    4,
    [70, 122],
    'lift',
    {
      heading: 'Find your ticket',
      body: 'Every bar here hides one',
      next: 'Unwrap one for me'
    },
    { css: '.pz-art { -webkit-mask-size: auto 100%; mask-size: auto 100%; }' }
  ),
  pickOne(
    22,
    'lift-a-cup',
    'Lift a cup',
    'The old cup trick, with a kinder ending.',
    'cup',
    3,
    [96, 96],
    'lift',
    {
      heading: 'Lift a cup',
      body: 'There is something under each',
      next: 'Lift one for me'
    }
  ),
  pickOne(
    23,
    'treasure-map',
    'Treasure map',
    'X marks the spot. For travel, outdoor and kids’ stores.',
    'cross',
    3,
    [52, 52],
    'pop',
    {
      heading: 'Dig for treasure',
      body: 'Pick an X and start digging',
      next: 'Dig for me'
    },
    {
      css: `.pz-set { width: 310px; max-width: 100%; height: 160px; margin: 0 auto; gap: 48px; border-radius: 16px; border: 3px solid ${accent}; background: radial-gradient(ellipse at 20% 90%, ${tint(24)} 0 42px, transparent 43px), radial-gradient(ellipse at 86% 14%, ${tint(24)} 0 50px, transparent 51px), ${tint(8)}; }
.pz-card:nth-child(1) { margin-top: -54px; }
.pz-card:nth-child(2) { margin-top: 50px; }
.pz-card:nth-child(3) { margin-top: -10px; }
.pz-card:not(:last-child)::after { content: ""; position: absolute; left: 58px; top: 26px; width: 34px; border-top: 4px dotted ${accent}; }`
    }
  ),
  pickOne(
    24,
    'lucky-number',
    'Lucky number',
    'Everyone has one. They tap it without thinking.',
    'star',
    9,
    [50, 50],
    'pop',
    {
      heading: 'Your lucky number?',
      body: 'Tap it and see what happens',
      next: 'Pick one for me'
    },
    {
      label: (i) => String(i + 1),
      css: `.pz-set { width: 296px; max-width: 100%; margin: 0 auto; gap: 10px; }
.pz-art { -webkit-mask: none; mask: none; border-radius: 14px; background: ${tint(12)}; border: 2px solid ${accent}; }
.pz-label { position: absolute; inset: 0; font-size: 24px; font-weight: 800; line-height: 50px; text-align: center; color: ${accent}; }
.pz-in:target .pz-label { opacity: 0; }`
    }
  ),
  style(
    25,
    'heads-or-tails',
    'Heads or tails',
    'Two coins, one call. The quickest game here.',
    'Game',
    ['game', 'coin', 'welcome offer'],
    `<div class="pz-set">
${['Heads', 'Tails']
  .map(
    (w, i) => `  <div class="pz-card">
    <a href="#pz-${i + 1}"></a>
    <div class="pz-in" id="pz-${i + 1}"><span class="pz-coin"><i class="pz-front">${w}</i><i class="pz-back"><span>${value}</span></i></span></div>
  </div>`
  )
  .join('\n')}
</div>`,
    `${choice}
.pz-set { gap: 26px; }
.pz-card { width: 126px; height: 126px; perspective: 700px; }
.pz-coin { position: absolute; inset: 0; transform-style: preserve-3d; transition: transform 1.2s cubic-bezier(.3,.7,.2,1); }
.pz-front, .pz-back { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; border-radius: 50%; font-style: normal; font-size: 20px; font-weight: 800; text-align: center; backface-visibility: hidden; -webkit-backface-visibility: hidden; }
.pz-front { border: 6px double ${accent}; background: ${tint(12)}; color: ${accent}; }
.pz-back { background: #dd1d1d; color: #ffffff; font-size: 15px; line-height: 1.1; transform: rotateY(180deg); }
.pz-value { display: block; font-size: 24px; }
.pz-in:target .pz-coin { transform: rotateY(900deg); }`,
    {
      heading: 'Heads or tails?',
      body: 'Call it. You win either way',
      next: 'Flip it for me'
    },
    { playMs: 2200 }
  )
]

export const quiet = '<div class="sp-none" aria-hidden="true"></div>'
export const quietCss = '.sp-none { display: none; }'

export function quiz(
  n: number,
  slug: string,
  title: string,
  description: string,
  heading: string,
  body: string,
  questions: NonNullable<SplitStyleOptions['questions']>,
  look?: SplitStyleOptions['look']
) {
  return style(
    n,
    slug,
    title,
    description,
    'Questions',
    ['questions', 'quiz', 'first-party data'],
    quiet,
    quietCss,
    { heading, body },
    { questions, ...(look ? { look } : {}) }
  )
}

const quizzes: SplitStyle[] = [
  quiz(
    31,
    'product-finder',
    'Product finder',
    'Three taps that tell you what to send first.',
    'Find your match',
    'Three quick taps',
    [
      {
        text: 'What are you shopping for?',
        options: ['Everyday use', 'A treat', 'A gift', 'Not sure yet']
      },
      {
        text: 'How often would you use it?',
        options: ['Every day', 'Every week', 'Now and then']
      },
      {
        text: 'What matters most to you?',
        options: ['Quality', 'Price', 'Fast delivery', 'Style']
      }
    ],
    'tiles'
  ),
  quiz(
    32,
    'how-did-you-find-us',
    'How did you find us?',
    'Shows which channel really brings your buyers.',
    'Quick one',
    'It helps us more than you think',
    [
      {
        text: 'How did you find us?',
        options: ['Instagram', 'TikTok', 'A friend', 'Google', 'Other']
      }
    ]
  ),
  quiz(
    33,
    'what-brings-you-here',
    'What brings you here?',
    'Splits browsers, gift buyers and returning shoppers.',
    'Hello there',
    'One tap, so we send the right things',
    [
      {
        text: 'What brings you here today?',
        options: ['Just looking', 'Buying a gift', 'Back for more', 'Saw an ad']
      }
    ],
    'tiles'
  ),
  quiz(
    34,
    'who-is-it-for',
    'Who is it for?',
    'Tells gift buyers from people buying for themselves.',
    'Finding a gift?',
    'We only send ideas that fit',
    [
      {
        text: 'Who are you shopping for?',
        options: ['Me', 'My partner', 'A parent', 'A friend']
      }
    ],
    'tiles'
  ),
  quiz(
    35,
    'what-is-stopping-you',
    'What is stopping you?',
    'Names the doubt, so your welcome emails can answer it.',
    'Not sure yet?',
    'Tell us and we will help',
    [
      {
        text: 'What is holding you back?',
        options: [
          'The price',
          'Shipping time',
          'Will it suit me?',
          'Just browsing'
        ]
      }
    ]
  ),
  quiz(
    36,
    'what-matters-most',
    'What matters most?',
    'Tells you which benefit to lead with in emails.',
    'Help us help you',
    'We send what fits, nothing else',
    [
      {
        text: 'What matters most to you?',
        options: ['Quality', 'Price', 'Speed', 'Style']
      }
    ],
    'tiles'
  ),
  quiz(
    37,
    'your-level',
    'Your level',
    'For sport, craft and skincare: new, regular or expert.',
    'Where are you at?',
    'So our tips fit your level',
    [
      {
        text: 'What is your level?',
        options: ['Beginner', 'Regular', 'Pro']
      }
    ],
    'levels'
  ),
  quiz(
    38,
    'your-budget',
    'Your budget',
    'Lets a flow show products in the right price range.',
    'No surprises',
    'So we send ideas in your range',
    [
      {
        text: 'What do you usually spend?',
        options: ['Under $25', '$25 to $50', '$50 to $100', 'Over $100']
      }
    ],
    'tiles'
  ),
  quiz(
    39,
    'pick-your-style',
    'Pick your style',
    'For fashion, home and beauty: their taste in one tap.',
    'What is your look?',
    'We send more of what you like',
    [
      {
        text: 'Which style is you?',
        options: ['Clean', 'Bold', 'Retro', 'Minimal']
      }
    ],
    'tiles'
  ),
  quiz(
    40,
    'this-or-that',
    'This or that',
    'Two big choices. The fastest quiz to answer.',
    'This or that?',
    'Tap your side',
    [
      {
        text: 'Which one is more you?',
        options: ['Dark', 'Light']
      }
    ],
    'versus'
  ),
  quiz(
    41,
    'find-your-size',
    'Find your size',
    'For clothing: know their size before the first email.',
    'Made to fit',
    'So we only send what fits you',
    [
      {
        text: 'What size do you wear?',
        options: ['XS', 'S', 'M', 'L', 'XL', '2XL']
      }
    ],
    'chips'
  ),
  quiz(
    42,
    'what-to-send',
    'What should we send?',
    'They choose the emails, so more of them get opened.',
    'Your inbox, your rules',
    'Pick what you want to hear about',
    [
      {
        text: 'What do you want most?',
        options: ['New arrivals', 'Restocks', 'Deals', 'Tips and guides']
      }
    ],
    'tiles'
  ),
  quiz(
    43,
    'shopping-type',
    'What is your shopping type?',
    'Three playful questions that sort planners from impulse buyers.',
    'Your shopping type',
    'Three questions, no wrong answers',
    [
      {
        text: 'How do you usually shop?',
        options: ['I plan ahead', 'I buy on a whim', 'I wait for a deal']
      },
      {
        text: 'Where do you spot new things?',
        options: ['Social media', 'Friends', 'Search', 'In stores']
      },
      {
        text: 'How often do you treat yourself?',
        options: ['Every week', 'Every month', 'Now and then']
      }
    ]
  ),
  quiz(
    44,
    'where-are-you',
    'Where are you?',
    'For stores that ship abroad: right prices, right delivery times.',
    'Where to?',
    'So the news we send is for your country',
    [
      {
        text: 'Where are you shopping from?',
        options: [
          'United States',
          'Canada',
          'United Kingdom',
          'Australia',
          'Europe',
          'Somewhere else'
        ]
      }
    ]
  )
]

const offers: SplitStyle[] = [
  style(
    51,
    'mystery-offer',
    'Mystery offer',
    'The offer stays a surprise until the email is in.',
    'Sign-up',
    ['mystery', 'welcome offer'],
    `<div class="pz-secret"><span class="pz-q">?</span><span class="pz-q">?</span><span class="pz-q">?</span></div><span class="pz-none">${value}</span>`,
    `.pz-secret { display: flex; align-items: center; justify-content: center; gap: 10px; }
.pz-q { width: 74px; height: 92px; border-radius: 14px; background: ${accent}; color: var(--gp-surface); font-size: 52px; font-weight: 800; line-height: 92px; text-align: center; animation: pz-nod 2.6s ease-in-out infinite; }
.pz-q:nth-child(2) { animation-delay: -.9s; }
.pz-q:nth-child(3) { animation-delay: -1.8s; }
.pz-none { display: none; }
@keyframes pz-nod { 50% { transform: translateY(-6px); } }`,
    {
      heading: 'Your mystery offer',
      body: 'Nobody knows it yet. Your email opens it',
      next: 'Reveal mine'
    },
    { mystery: true }
  ),
  style(
    52,
    'yes-or-no',
    'Yes or no',
    'One easy yes before the email. Small step, big difference.',
    'Sign-up',
    ['welcome offer', 'micro commitment'],
    quiet,
    quietCss,
    {
      heading: 'Want?',
      body: 'Two taps. That is all it takes',
      next: 'Yes please'
    }
  ),
  style(
    53,
    'before-you-go',
    'Before you go',
    'For the visitor who is leaving. One last fair offer, on a coupon.',
    'Sign-up',
    ['welcome offer', 'leaving'],
    `<div class="pz-coupon"><span class="pz-worth">${value}</span><span class="pz-stub">Yours</span></div>`,
    `.pz-coupon { display: flex; align-items: stretch; width: 290px; max-width: 100%; margin: 0 auto; min-height: 96px; border-radius: 14px; background: #dd1d1d; color: #ffffff; -webkit-mask: radial-gradient(circle 11px at 200px 0, transparent 98%, #000) center / 100% 51% top no-repeat, radial-gradient(circle 11px at 200px 100%, transparent 98%, #000) bottom / 100% 51% no-repeat; mask: radial-gradient(circle 11px at 200px 0, transparent 98%, #000) top / 100% 51% no-repeat, radial-gradient(circle 11px at 200px 100%, transparent 98%, #000) bottom / 100% 51% no-repeat; }
.pz-worth { flex: 0 0 200px; display: flex; flex-direction: column; align-items: center; justify-content: center; font-size: 16px; font-weight: 700; line-height: 1.1; padding: 10px; border-right: 2px dashed #ffffff; }
.pz-value { font-size: 36px; font-weight: 800; }
.pz-stub { flex: 1; display: flex; align-items: center; justify-content: center; font-size: 17px; font-weight: 800; }`,
    {
      heading: 'Before you go, take',
      body: 'It would be a shame to leave it here',
      next: 'Take it with me'
    }
  ),
  style(
    54,
    'members-only',
    'Members only',
    'A club, not a coupon. For premium brands.',
    'Sign-up',
    ['members', 'premium'],
    '<div class="pz-pass"><i class="pz-crown"></i><span class="pz-name">Member</span><span class="pz-line"></span></div>',
    `.pz-pass { position: relative; width: 230px; height: 132px; margin: 0 auto; border-radius: 16px; background: linear-gradient(135deg, ${tint(60)}, transparent 60%), ${accent}; color: var(--gp-surface); text-align: left; transform: rotate(-3deg); }
.pz-crown { position: absolute; left: 18px; top: 16px; width: 38px; height: 38px; ${paint('crown')} background: var(--gp-surface); }
.pz-name { position: absolute; left: 20px; bottom: 34px; font-size: 20px; font-weight: 800; }
.pz-line { position: absolute; left: 20px; right: 70px; bottom: 20px; height: 5px; border-radius: 5px; background: var(--gp-surface); opacity: .5; }`,
    {
      heading: 'Members get',
      body: 'First to know, first to buy',
      next: 'Become a member'
    }
  ),
  style(
    55,
    'the-good-stuff',
    'The good stuff, weekly',
    'A plain, friendly newsletter sign-up.',
    'Sign-up',
    ['newsletter', 'simple'],
    '<div class="pz-mail"></div>',
    `.pz-mail { width: 120px; height: 104px; margin: 0 auto; ${paint('envelope')} }`,
    {
      heading: 'Join our letter for',
      body: 'Good things, once in a while. No spam',
      next: 'Count me in'
    }
  )
]

/**
 * Best evidence first (spin, scratch, slot, gift and plinko have public
 * numbers behind them); a game, a quiz and an offer among the first four.
 */
const bySlug = new Map(
  [
    wheel,
    scratch,
    slots,
    plinko,
    hold,
    dice,
    gacha,
    eight,
    bubbles,
    balls,
    ...games,
    ...quizzes,
    ...offers
  ].map((s) => [s.slug, s])
)
/** The whole order, the three styles of POP-SPLIT-001 among them. */
export const libraryOrder = [
  'spin-to-win',
  'scratch-card',
  'product-finder',
  'mystery-offer',
  'pick-a-gift',
  'pick-a-card',
  'slot-machine',
  'plinko',
  'yes-or-no',
  'quick-quiz',
  'press-and-hold',
  'welcome-offer',
  ...[...bySlug.keys()].filter(
    (s) =>
      ![
        'spin-to-win',
        'scratch-card',
        'product-finder',
        'mystery-offer',
        'pick-a-gift',
        'slot-machine',
        'plinko',
        'yes-or-no',
        'press-and-hold'
      ].includes(s)
  )
]
export const libraryStyles: readonly SplitStyle[] = libraryOrder.flatMap(
  (s) => bySlug.get(s) ?? []
)
