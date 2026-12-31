import {
  accent,
  choice,
  one,
  paint,
  pickOne,
  played,
  quiet,
  quietCss,
  quiz,
  style,
  three,
  threeCss,
  tint,
  value,
  win
} from './library'
import type { SplitStyle } from './split'

/**
 * POP-LIB-100: the rest of the owner's 100 popup ideas, in his layout and
 * under the same rules as `./library`: every game gives the store's one
 * offer, so none says that skill, speed or luck changes it, and none names a
 * count, a clock or a prize the store does not have. An idea that needed a
 * timer or a drag is one or a few taps here: every game must also work with
 * a keyboard and end for everybody.
 *
 * The ideas that are not here, and why: `docs/handoffs/POP-LIB-100.md`.
 */

const winCard = `<span class="pz-win">${value}</span>`
/** The reward comes out of the middle of the scene, not of what was picked. */
const stageWin = `${win}
.gros-root.gros-revealed .pz-stage > .pz-win { transform: translate(-50%, -50%) scale(1); }`

/** Choices that look different, each with its own words or picture. */
const picks = (labels: string[]) =>
  `<div class="pz-set">\n${labels
    .map(
      (label, i) => `  <div class="pz-card">
    <a href="#pz-${i + 1}"></a>
    <div class="pz-in" id="pz-${i + 1}"><span class="pz-art">${label}</span></div>
  </div>`
    )
    .join('\n')}\n</div>`
/** The word a screen reader says for a choice (`runtime.ts`). */
const say = (word: string) => `<b class="pz-say">${word}</b>`
const pressed = `.pz-art { display: flex; align-items: center; justify-content: center; border-radius: 12px; border: 2px solid ${accent}; background: ${tint(12)}; font-size: 17px; font-weight: 800; }
.pz-in:target .pz-art { background: #dd1d1d; border-color: #dd1d1d; color: #ffffff; }`

const ribbon = pickOne(
  61,
  'cut-the-ribbon',
  'Cut the ribbon',
  'Three tied boxes, one snip. Good for launches and openings.',
  'bow',
  3,
  [96, 118],
  'pop',
  {
    heading: 'Cut a ribbon',
    body: 'One snip opens the box',
    next: 'Cut one for me'
  },
  {
    css: `.pz-in::before { content: ""; position: absolute; left: 4px; right: 4px; bottom: 0; height: 68px; border-radius: 10px; background: linear-gradient(90deg, transparent 42%, var(--gp-surface) 42% 58%, transparent 58%), ${accent}; }
.pz-art, .pz-in:target .pz-art { background: none; -webkit-mask: none; mask: none; transform: none; opacity: 1; }
.pz-art::before, .pz-art::after { content: ""; position: absolute; left: 6px; right: 6px; top: 0; height: 84px; background: ${accent}; -webkit-mask: var(--pz-a) center top / contain no-repeat; mask: var(--pz-a) center top / contain no-repeat; transition: transform .5s, opacity .5s; }
.pz-art::before { clip-path: inset(0 50% 0 0); }
.pz-art::after { clip-path: inset(0 0 0 50%); }
.pz-in:target .pz-art::before { transform: translate(-22px, 16px) rotate(-38deg); opacity: 0; }
.pz-in:target .pz-art::after { transform: translate(22px, 16px) rotate(38deg); opacity: 0; }
.pz-in:target > .pz-win { top: 72%; }`
  }
)

const cracker = style(
  62,
  'pull-a-cracker',
  'Pull a cracker',
  'One pull and it snaps open. Made for Christmas and New Year.',
  'Game',
  ['game', 'holiday', 'welcome offer'],
  played(`      <span class="pz-half pz-left"></span><span class="pz-half pz-right"></span>
      ${winCard}`),
  `${one(300, 150)}
.pz-half { position: absolute; left: 50%; top: 50%; width: 250px; height: 250px; margin: -125px; ${paint('cracker')} transition: transform .5s cubic-bezier(.3,1.4,.5,1) .25s; }
.pz-play { overflow: hidden; }
.pz-left { clip-path: inset(0 50% 0 0); }
.pz-right { clip-path: inset(0 0 0 50%); }
@keyframes pz-tug { 25% { transform: translateX(-7px); } 50% { transform: translateX(7px); } 75% { transform: translateX(-5px); } }
.pz-in:target { animation: pz-tug .25s; }
.pz-in:target .pz-left { transform: translateX(-44px) rotate(-9deg); }
.pz-in:target .pz-right { transform: translateX(44px) rotate(9deg); }
${win}`,
  {
    heading: 'Pull the cracker',
    body: 'Something nice pops out',
    next: 'Pull it'
  },
  { playMs: 1800 }
)

const letters = ['F', 'T', 'G', 'I']
const scramble = style(
  63,
  'word-scramble',
  'Word scramble',
  'Four letters to put in order. A small puzzle anyone can solve.',
  'Game',
  ['game', 'puzzle', 'welcome offer'],
  `<div class="pz-stage"><div class="pz-word">${['G', 'I', 'F', 'T'].map((l, i) => `<span class="pz-slot pz-s${i + 1}">${l}</span>`).join('')}</div>
${three(4, (i) => `<b class="pz-say">${letters[i]}</b>`, [1, 2, 3, 4]).replaceAll(`      ${winCard}\n`, '')}
${winCard}</div>`,
  `${choice}
.pz-stage { position: relative; }
.pz-word { display: flex; justify-content: center; gap: 10px; margin-bottom: 22px; }
.pz-slot { width: 50px; height: 50px; border-bottom: 4px solid ${accent}; font-size: 30px; font-weight: 800; line-height: 50px; text-align: center; color: transparent; }
${[1, 2, 3, 4]
  .map(
    (n) =>
      `${[1, 2, 3, 4]
        .filter((k) => k >= n)
        .map((k) => `.gros-root[data-picked="${k}"] .pz-s${n}`)
        .join(', ')} { color: var(--gp-text); }`
  )
  .join('\n')}
.pz-card { width: 58px; height: 58px; }
.pz-art { border-radius: 12px; background: ${accent}; color: var(--gp-surface); font-size: 28px; font-weight: 800; line-height: 58px; text-align: center; }
.gros-root.gros-revealed .pz-in:not(:target) { opacity: 1; }
.pz-in:target .pz-art { opacity: .15; }
@keyframes pz-no { 25%, 75% { transform: translateX(-6px); } 50% { transform: translateX(6px); } }
.pz-card.gros-wrong { animation: pz-no .3s; }
${stageWin}
.pz-stage > .pz-win { top: 78%; }
.gros-root.gros-revealed .pz-stage > .pz-win { transition-delay: .6s; }`,
  {
    heading: 'Unscramble the word',
    body: 'Tap the letters in the right order. Hint: a present',
    next: 'Show me the next letter'
  },
  { play: 'order', order: [3, 4, 1, 2], playMs: 2000 }
)

const spots = [
  ['star', 14, 10],
  ['heart', 78, 6],
  ['cup', 46, 44],
  ['clover', 8, 76],
  ['diamond', 80, 76]
] as const
const scene = (changed: boolean) =>
  spots
    .map(
      ([icon], i) =>
        `<i class="pz-thing pz-p${i + 1} pz-${changed && i === 3 ? 'star' : icon}"></i>`
    )
    .join('')
const spot = style(
  64,
  'spot-the-difference',
  'Spot the difference',
  'Two pictures, one small change. Slows people down in a good way.',
  'Game',
  ['game', 'puzzle', 'welcome offer'],
  `<div class="pz-two"><div class="pz-scene">${scene(false)}</div><div class="pz-scene">${scene(true)}
  <div class="pz-card"><a href="#pz-1"></a><div class="pz-in" id="pz-1"><span class="pz-found"></span></div></div></div>
${winCard}</div>`,
  `.pz-two { position: relative; display: flex; justify-content: center; gap: 12px; }
.pz-scene { position: relative; width: 148px; height: 164px; border-radius: 14px; background: ${tint(12)}; }
.pz-thing { position: absolute; width: 34px; height: 34px; }
${spots.map(([, x, y], i) => `.pz-p${i + 1} { left: calc(${x}% - 4px); top: calc(${y}% - 4px); }`).join('\n')}
${(['star', 'heart', 'cup', 'clover', 'diamond'] as const).map((k) => `.pz-${k} { ${paint(k)} }`).join('\n')}
.pz-card { position: absolute; left: 0; bottom: 0; width: 56px; height: 56px; }
.pz-card a { position: absolute; inset: 0; z-index: 2; }
.pz-found { position: absolute; inset: 2px; border-radius: 50%; border: 4px solid #dd1d1d; opacity: 0; transition: opacity .2s; }
.pz-in:target .pz-found { opacity: 1; }
${win}
.gros-root.gros-revealed .pz-two > .pz-win { transform: translate(-50%, -50%) scale(1); transition-delay: .7s; }`,
  {
    heading: 'Spot the difference',
    body: 'Tap what changed in the second picture',
    next: 'Show me'
  },
  { playMs: 2100 }
)

const drops = style(
  65,
  'catch-the-drops',
  'Catch the drops',
  'Drops fall slowly. Tap three to catch them.',
  'Game',
  ['game', 'catch', 'welcome offer'],
  three(5, () => ''),
  `${win}
${threeCss}
.pz-set { height: 180px; gap: 6px; align-items: flex-start; overflow: hidden; }
.pz-card { width: 56px; height: 68px; animation: pz-fall 6s linear infinite; }
${[0, 3.4, 1.6, 4.6, 0.8].map((s, i) => `.pz-card:nth-child(${i + 1}) { animation-delay: -${s}s; top: ${[30, 76, 10, 90, 48][i]}px; }`).join('\n')}
@keyframes pz-fall { from { top: -70px; } to { top: 184px; } }
.pz-card:has(:target) { animation-play-state: paused; }
.pz-card:hover .pz-art { transform: none; }
.pz-art { ${paint('drop')} }
.pz-in:target .pz-art { background: #dd1d1d; transform: scale(1.12); }
.gros-root.gros-revealed .pz-set { overflow: visible; }`,
  {
    heading: 'Catch 3 drops',
    body: 'Tap them as they fall. There is no rush',
    next: 'Catch one for me'
  },
  { playMs: 1500 }
)

const moles = style(
  66,
  'whack-a-mole',
  'Whack-a-mole',
  'Moles pop up, visitors tap three. Playful, for kids’ and pet stores.',
  'Game',
  ['game', 'whack', 'welcome offer'],
  three(6, () => ''),
  `${win}
${threeCss}
.pz-set { display: grid; grid-template-columns: repeat(3, 88px); gap: 10px 12px; }
.pz-card { width: 88px; height: 80px; overflow: hidden; border-bottom: 7px solid ${accent}; border-radius: 0 0 14px 14px; }
.pz-card:has([id$="-3"]:target) { overflow: visible; }
.pz-art { inset: 6px 10px 0; ${paint('mole')} -webkit-mask-position: bottom; mask-position: bottom; animation: pz-peek 3s ease-in-out infinite; }
${[0, 1.7, 0.8, 2.3, 1.1, 0.4].map((s, i) => `.pz-card:nth-child(${i + 1}) .pz-art { animation-delay: -${s}s; }`).join('\n')}
@keyframes pz-peek { 0%, 100% { transform: translateY(46px); } 30%, 75% { transform: none; } }
.pz-card:hover .pz-art { transform: none; }
.pz-in:target .pz-art { animation: none; background: #dd1d1d; transform: translateY(34px); }
[id$="-3"]:target .pz-art { opacity: 0; transition: opacity .2s .3s; }`,
  {
    heading: 'Bop 3 moles',
    body: 'Tap any three. They do not bite',
    next: 'Bop one for me'
  },
  { playMs: 1500 }
)

const race = style(
  67,
  'tap-race',
  'Tap race',
  'Ten quick taps fill the circle. For sport and energy brands.',
  'Game',
  ['game', 'tap', 'welcome offer'],
  played(`      <span class="pz-ring"><i class="pz-fill"></i><i class="pz-hand"></i></span>
      ${winCard}`),
  `${one(170, 170)}
.pz-play { -webkit-user-select: none; user-select: none; touch-action: manipulation; }
.pz-play:active .pz-ring { transform: scale(.95); }
.pz-ring { position: absolute; inset: 0; border-radius: 50%; overflow: hidden; border: 6px solid ${accent}; background: ${tint(10)}; }
.pz-fill { position: absolute; inset: 0; background: ${tint(55)}; transform: scaleY(var(--gros-tapped, 0)); transform-origin: bottom; transition: transform .12s; }
.pz-hand { position: absolute; inset: 42px; ${paint('finger')} background: var(--gp-text); }
.pz-in:target .pz-hand { opacity: 0; }
${win}`,
  {
    heading: 'Tap 10 times',
    body: 'Fill the circle and it is yours',
    next: 'Fill it for me'
  },
  { play: 'tap', taps: 10, playMs: 1500 }
)

const striker = style(
  68,
  'high-striker',
  'High striker',
  'The fair game with the bell on top. One swing rings it.',
  'Game',
  ['game', 'fair', 'welcome offer'],
  played(`      <span class="pz-bell"></span><span class="pz-tower"></span><span class="pz-puck"></span><span class="pz-pad"></span>
      ${winCard}`),
  `${one(180, 200)}
.pz-bell { position: absolute; left: 62px; top: 0; width: 56px; height: 56px; ${paint('bell')} }
.pz-tower { position: absolute; left: 76px; top: 60px; width: 28px; height: 118px; border-radius: 8px; background: repeating-linear-gradient(transparent 0 20px, var(--gp-surface) 20px 23px), ${tint(35)}; }
.pz-puck { position: absolute; left: 68px; top: 156px; width: 44px; height: 18px; border-radius: 8px; background: #dd1d1d; box-shadow: 0 0 0 3px var(--gp-surface); }
.pz-pad { position: absolute; left: 34px; right: 34px; bottom: 0; height: 20px; border-radius: 10px 10px 4px 4px; background: ${accent}; }
@keyframes pz-shoot { 0% { transform: none; } 12% { transform: translateY(6px); } 62% { transform: translateY(-104px); } 100% { transform: translateY(-104px); } }
@keyframes pz-ring { 0%, 100% { transform: none; } 20%, 60% { transform: rotate(-16deg); } 40%, 80% { transform: rotate(16deg); } }
.pz-in:target .pz-puck { transform: translateY(-104px); animation: pz-shoot .9s cubic-bezier(.2,.7,.3,1); }
.pz-in:target .pz-bell { animation: pz-ring .5s .6s; }
${win}
.pz-in:target > .pz-win { transition-delay: 1.1s; }`,
  {
    heading: 'Ring the bell',
    body: 'One good swing is all it takes',
    next: 'Swing the hammer'
  },
  { playMs: 2500 }
)

const darts = style(
  69,
  'darts',
  'Darts',
  'One throw, straight to the middle.',
  'Game',
  ['game', 'darts', 'welcome offer'],
  played(`      <span class="pz-target"></span><span class="pz-dart"></span>
      ${winCard}`),
  `${one(250, 180)}
.pz-target { position: absolute; left: 10px; top: 5px; width: 170px; height: 170px; border-radius: 50%; border: 6px solid ${accent}; background: radial-gradient(circle, #dd1d1d 0 13px, var(--gp-surface) 14px 30px, ${accent} 31px 48px, var(--gp-surface) 49px 64px, ${tint(40)} 65px); }
.pz-dart { position: absolute; left: 164px; top: 92px; width: 84px; height: 84px; ${paint('dart')} background: var(--gp-text); transition: transform .4s cubic-bezier(.5,0,.8,.6); }
.pz-in:target .pz-dart { transform: translate(-68px, -78px) scale(.8); }
${win}
.pz-in:target > .pz-win { transition-delay: .9s; }`,
  {
    heading: 'Hit the bullseye',
    body: 'You have one dart and a steady hand',
    next: 'Throw it'
  },
  { playMs: 2300 }
)

const mines = style(
  70,
  'minesweeper',
  'Minesweeper',
  'Sixteen tiles, three to open and nothing to fear.',
  'Game',
  ['game', 'tiles', 'welcome offer'],
  three(16, () => ''),
  `${win}
${threeCss}
.pz-set { display: grid; grid-template-columns: repeat(4, 46px); gap: 6px; }
.pz-card { width: 46px; height: 46px; border-radius: 8px; background: ${tint(14)}; }
.pz-in::before { content: ""; position: absolute; inset: 9px; ${paint('diamond')} opacity: 0; }
.pz-in .pz-in::before { content: none; }
.pz-card:has(:target) .pz-in::before { opacity: 1; }
.pz-art { border-radius: 8px; background: ${accent}; box-shadow: inset 0 -4px 0 rgba(0,0,0,.22); }
.pz-card:hover .pz-art { transform: none; filter: brightness(1.12); }
.pz-in:target .pz-art { opacity: 0; }`,
  {
    heading: 'Open 3 tiles',
    body: 'No mines today, only good things',
    next: 'Open one for me'
  },
  { playMs: 1500 }
)

const higher = style(
  71,
  'higher-or-lower',
  'Higher or lower',
  'Guess the next card. Two choices, quick to answer.',
  'Game',
  ['game', 'cards', 'welcome offer'],
  `<div class="pz-stage"><div class="pz-table"><span class="pz-play-card">7</span><span class="pz-play-card pz-next-card">?</span></div>
${picks(['Higher', 'Lower'].map(say))}
${winCard}</div>`,
  `${choice}
.pz-stage { position: relative; }
.pz-table { display: flex; justify-content: center; gap: 16px; margin-bottom: 18px; }
.pz-play-card { width: 78px; height: 106px; border-radius: 12px; border: 3px solid ${accent}; background: var(--gp-surface); font-size: 44px; font-weight: 800; line-height: 100px; text-align: center; color: ${accent}; }
.pz-next-card { background: ${accent}; color: var(--gp-surface); transition: transform .5s; }
.gros-root.gros-revealed .pz-next-card { transform: rotateY(180deg); color: transparent; }
.pz-card { width: 124px; height: 48px; }
${pressed}
${win}
.pz-stage > .pz-win { left: calc(50% + 47px); top: 53px; }
.gros-root.gros-revealed .pz-stage > .pz-win { transform: translate(-50%, -50%) scale(1); }`,
  {
    heading: 'Higher or lower?',
    body: 'Guess the next card. You win either way',
    next: 'Guess for me'
  },
  { playMs: 1900 }
)

const clock = style(
  72,
  'stop-the-clock',
  'Stop the clock',
  'The hand turns until they tap. Any moment is the right one.',
  'Game',
  ['game', 'timing', 'welcome offer'],
  played(`      <span class="pz-knob"></span><span class="pz-face"><i class="pz-hand"></i><i class="pz-hub"></i></span>
      ${winCard}`),
  `${one(180, 200)}
.pz-knob { position: absolute; left: 76px; top: 0; width: 28px; height: 26px; border-radius: 6px 6px 0 0; background: ${accent}; }
.pz-face { position: absolute; left: 0; top: 20px; width: 180px; height: 180px; border-radius: 50%; border: 9px solid ${accent}; background: radial-gradient(circle, var(--gp-surface) 0 62px, transparent 63px), repeating-conic-gradient(from -2deg, var(--gp-text) 0 4deg, transparent 4deg 30deg), var(--gp-surface); }
.pz-hand { position: absolute; left: 50%; bottom: 50%; width: 6px; height: 62px; margin-left: -3px; border-radius: 3px; background: #dd1d1d; transform-origin: bottom; animation: pz-turn 2.4s linear infinite; }
.pz-hub { position: absolute; left: 50%; top: 50%; width: 18px; height: 18px; margin: -9px; border-radius: 50%; background: #dd1d1d; }
@keyframes pz-turn { to { transform: rotate(360deg); } }
.pz-in:target .pz-hand { animation-play-state: paused; }
.pz-in:target .pz-knob { transform: translateY(5px); }
${win}
.pz-in:target > .pz-win { top: 55%; transition-delay: .6s; }`,
  {
    heading: 'Stop the clock',
    body: 'Tap whenever it feels right',
    next: 'Stop it now'
  },
  { playMs: 1900 }
)

/** X to move, and each of the three free squares makes a line. */
const board = ['X', '', 'X', 'O', 'X', 'O', '', 'O', '']
const toe = style(
  73,
  'tic-tac-toe',
  'Tic-tac-toe',
  'One move left, and every free square wins.',
  'Game',
  ['game', 'puzzle', 'welcome offer'],
  `<div class="pz-board">${board
    .map((mark, i) =>
      mark
        ? `<span class="pz-cell pz-${mark.toLowerCase()}">${mark}</span>`
        : `<div class="pz-cell pz-card"><a href="#pz-${i}"></a><div class="pz-in" id="pz-${i}"><span class="pz-art">X</span>${winCard}</div></div>`
    )
    .join('')}</div>`,
  `.pz-board { display: grid; grid-template-columns: repeat(3, 62px); gap: 5px; justify-content: center; }
.pz-cell { position: relative; height: 62px; border-radius: 10px; background: ${tint(12)}; font-size: 36px; font-weight: 800; line-height: 62px; text-align: center; }
.pz-x { color: ${accent}; }
.pz-o { color: var(--gp-text); }
.pz-card { background: transparent; box-shadow: inset 0 0 0 3px ${accent}; }
.pz-card a { position: absolute; inset: 0; z-index: 2; }
.pz-in { position: absolute; inset: 0; }
.pz-in:target { z-index: 4; }
.pz-art { position: absolute; inset: 0; border-radius: 10px; opacity: 0; }
.pz-card:hover .pz-art { opacity: .35; }
.pz-in:target .pz-art { opacity: 1; background: #dd1d1d; color: #ffffff; }
${win}
.pz-in:target > .pz-win { transition-delay: .7s; }`,
  {
    heading: 'Your move',
    body: 'You are X. Any free square wins',
    next: 'Play it for me'
  },
  { playMs: 2100 }
)

const hands = ['rock', 'paper', 'scissors'] as const
const rps = style(
  74,
  'rock-paper-scissors',
  'Rock paper scissors',
  'Everybody knows the rules. Today the visitor wins.',
  'Game',
  ['game', 'hands', 'welcome offer'],
  `<div class="pz-stage"><div class="pz-them"><span class="pz-ask">?</span><i class="pz-reply"></i></div>
${picks(hands.map((h) => `<i class="pz-hand pz-${h}"></i>${say(h)}`))}
${winCard}</div>`,
  `${choice}
.pz-stage { position: relative; }
.pz-them { position: relative; width: 74px; height: 74px; margin: 0 auto 16px; border-radius: 50%; background: ${tint(18)}; font-size: 38px; font-weight: 800; line-height: 74px; text-align: center; color: ${accent}; }
.pz-reply { position: absolute; inset: 12px; opacity: 0; }
.gros-root.gros-revealed .pz-ask { visibility: hidden; }
.gros-root.gros-revealed .pz-reply { opacity: 1; }
${hands.map((h) => `.pz-${h} { ${paint(h)} }`).join('\n')}
${hands.map((_, i) => `.pz-stage:has(#pz-${i + 1}:target) .pz-reply { ${paint(hands[(i + 2) % 3]!)} }`).join('\n')}
.pz-card { width: 88px; height: 88px; }
${pressed}
.pz-hand { width: 58px; height: 58px; }
.pz-say { position: absolute; inset: 0; color: transparent; font-size: 1px; }
.pz-in:target .pz-hand { background: #ffffff; }
${win}
.pz-stage > .pz-win { top: 37px; }
.gros-root.gros-revealed .pz-stage > .pz-win { transform: translate(-50%, -50%) scale(1); transition-delay: 1s; }`,
  {
    heading: 'Rock, paper, scissors',
    body: 'Pick your hand. Today we let you win',
    next: 'Pick one for me'
  },
  { playMs: 2400 }
)

const pair = style(
  75,
  'memory-match',
  'Memory match',
  'Turn over two cards and find a pair.',
  'Game',
  ['game', 'memory', 'welcome offer'],
  three(6, () => '<i class="pz-pic"></i>', [1, 2]),
  `${choice}
.gros-root.gros-revealed .pz-in:not(:target) { opacity: 1; }
.pz-set { display: grid; grid-template-columns: repeat(3, 82px); gap: 10px; }
.pz-card { width: 82px; height: 84px; }
.pz-art { border-radius: 12px; background: ${accent}; }
.pz-art::before { content: "?"; position: absolute; inset: 0; font-size: 34px; font-weight: 800; line-height: 84px; text-align: center; color: var(--gp-surface); }
.pz-pic { position: absolute; inset: 14px; ${paint('heart')} opacity: 0; }
.pz-in:target .pz-art { background: ${tint(14)}; box-shadow: inset 0 0 0 3px ${accent}; transform: rotateY(180deg); }
.pz-in:target .pz-art::before { opacity: 0; }
.pz-in:target .pz-pic { opacity: 1; }
${win}
.pz-win { visibility: hidden; }
[id$="-2"]:target > .pz-win { visibility: visible; transition-delay: .9s; }`,
  {
    heading: 'Find a pair',
    body: 'Turn over any two cards',
    next: 'Turn one for me'
  },
  { playMs: 2200 }
)

const sticker = style(
  76,
  'peel-the-sticker',
  'Peel the sticker',
  'The corner is already up. Nobody leaves it there.',
  'Game',
  ['game', 'peel', 'welcome offer'],
  played(`      <span class="pz-under">${value}</span>
      <span class="pz-sticker"></span><span class="pz-fold"></span>`),
  `${one(180, 180)}
.pz-play { border-radius: 50%; }
.pz-under { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 20px; border-radius: 50%; border: 3px dashed ${accent}; background: ${tint(12)}; color: ${accent}; font-size: 19px; font-weight: 700; line-height: 1.1; text-align: center; }
.pz-value { font-size: 40px; font-weight: 800; overflow-wrap: anywhere; }
.pz-sticker { position: absolute; inset: 0; border-radius: 50%; background: ${accent}; clip-path: polygon(0 0, 100% 0, 100% 52%, 52% 100%, 0 100%); transition: clip-path .9s ease-in; }
.pz-sticker::after { content: "Peel"; position: absolute; inset: 0; color: var(--gp-surface); font-size: 32px; font-weight: 800; line-height: 172px; text-align: center; transform: rotate(-8deg); }
.pz-fold { position: absolute; right: 24px; bottom: 24px; width: 66px; height: 66px; border-radius: 40px 0 6px; background: ${tint(45)}; background-color: var(--gp-surface); background-image: linear-gradient(135deg, ${tint(70)}, ${tint(25)}); clip-path: polygon(0 100%, 100% 0, 0 0); transition: transform .9s ease-in, opacity .2s .75s; }
.pz-play:hover .pz-fold { transform: translate(-4px, -4px); }
.pz-in:target .pz-sticker { clip-path: polygon(0 0, 0 0, 0 0, 0 0, 0 0); }
.pz-in:target .pz-fold { transform: translate(-100px, -100px) scale(1.5); opacity: 0; }`,
  {
    heading: 'Peel the sticker',
    body: 'See what is hiding under it',
    next: 'Peel it for me'
  },
  { playMs: 2300 }
)

const cold = style(
  77,
  'hot-or-cold',
  'Hot or cold',
  'Three taps, warmer every time, until it is found.',
  'Game',
  ['game', 'search', 'welcome offer'],
  three(
    15,
    () =>
      '<b class="pz-w1">Cold</b><b class="pz-w2">Warm</b><b class="pz-w3">Hot</b>'
  ),
  `${win}
${threeCss}
.pz-set { display: grid; grid-template-columns: repeat(5, 54px); gap: 6px; }
.pz-card { width: 54px; height: 54px; }
.pz-art { border-radius: 10px; background: ${tint(16)}; }
.pz-card:hover .pz-art { transform: none; background: ${tint(34)}; }
.pz-art b { position: absolute; inset: 0; font-size: 14px; font-weight: 800; line-height: 54px; text-align: center; opacity: 0; }
[id$="-1"]:target .pz-w1, [id$="-2"]:target .pz-w2, [id$="-3"]:target .pz-w3 { opacity: 1; }
[id$="-1"]:target .pz-art { background: ${tint(30)}; }
[id$="-2"]:target .pz-art { background: ${accent}; color: var(--gp-surface); }
[id$="-3"]:target .pz-art { background: #dd1d1d; color: #ffffff; }
[id$="-3"]:target > .pz-win { transition-delay: .9s; }`,
  {
    heading: 'Hot or cold?',
    body: 'Something is hidden here. Tap to look for it',
    next: 'Look for me'
  },
  { playMs: 2200 }
)

const tarot = pickOne(
  78,
  'draw-a-card',
  'Draw a card',
  'Five cards in a fan, like a fortune teller’s. For moody brands.',
  'moon',
  5,
  [66, 106],
  'lift',
  {
    heading: 'Draw a card',
    body: 'Your fortune looks good from here',
    next: 'Draw one for me'
  },
  {
    css: `.pz-set { flex-wrap: nowrap; gap: 0; height: 160px; }
.pz-card { margin: 0 -12px; transform-origin: 50% 160%; }
${[-22, -11, 0, 11, 22].map((d, i) => `.pz-card:nth-child(${i + 1}) { transform: rotate(${d}deg)${d ? '' : ' translateY(-2px)'}; }`).join('\n')}
.pz-card:has(:target) { z-index: 4; }
.pz-in { border-radius: 10px; }
.pz-art { background: ${accent}; -webkit-mask: none; mask: none; border-radius: 10px; box-shadow: 0 0 0 2px var(--gp-surface); }
.pz-art::before { content: ""; position: absolute; inset: 8px; border-radius: 6px; border: 1.5px solid var(--gp-surface); }
.pz-art::after { content: ""; position: absolute; inset: 30px 13px; background: var(--gp-surface); -webkit-mask: var(--pz-a) center / contain no-repeat; mask: var(--pz-a) center / contain no-repeat; }
.pz-in:target .pz-art { transform: translateY(-20px); }
.pz-in:target > .pz-win { top: 40%; }`
  }
)

const roulette = style(
  79,
  'red-or-black',
  'Red or black',
  'They choose a color, the wheel does the rest.',
  'Game',
  ['game', 'wheel', 'welcome offer'],
  `<div class="pz-stage"><div class="pz-wheel"><i class="pz-ball"></i></div><span class="pz-hub"></span>
${picks(['Red', 'Black'].map(say))}
${winCard}</div>`,
  `${choice}
.pz-stage { position: relative; }
.pz-wheel { position: relative; width: 142px; height: 142px; margin: 0 auto 16px; border-radius: 50%; border: 7px solid ${accent}; background: repeating-conic-gradient(#b3141c 0 22.5deg, #161616 22.5deg 45deg); transition: transform 2.4s cubic-bezier(.12,.75,.1,1); }
.pz-hub { position: absolute; left: 50%; top: 71px; width: 62px; height: 62px; margin: -31px; border-radius: 50%; background: var(--gp-surface); border: 4px solid ${accent}; }
.pz-ball { position: absolute; left: 50%; top: 7px; width: 15px; height: 15px; margin-left: -7px; border-radius: 50%; background: #fafafa; }
.gros-root.gros-revealed .pz-wheel { transform: rotate(1450deg); }
.pz-card { width: 118px; height: 48px; }
.pz-art { display: flex; align-items: center; justify-content: center; border-radius: 12px; border: 2px solid #fafafa; background: #b3141c; color: #fafafa; font-size: 17px; font-weight: 800; }
.pz-card:nth-child(2) .pz-art { background: #161616; }
${win}
.pz-stage > .pz-win { top: 71px; }
.gros-root.gros-revealed .pz-stage > .pz-win { transform: translate(-50%, -50%) scale(1); transition-delay: 2.4s; }`,
  {
    heading: 'Red or black?',
    body: 'Pick a color. Both win today',
    next: 'Pick one for me'
  },
  { playMs: 3700 }
)

const safe = style(
  80,
  'crack-the-safe',
  'Crack the safe',
  'Turn the dial, hear nothing, and the door swings open.',
  'Game',
  ['game', 'safe', 'welcome offer'],
  played(`      <span class="pz-under">${value}</span>
      <span class="pz-door"><i class="pz-dial"></i><i class="pz-bar"></i></span>`),
  `${one(210, 180)}
.pz-in { border-radius: 16px; border: 9px solid ${accent}; background: ${tint(16)}; perspective: 700px; }
.pz-under { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 10px 14px 10px 34px; color: ${accent}; font-size: 17px; font-weight: 700; line-height: 1.1; text-align: center; opacity: 0; transition: opacity .3s 1.5s; }
.pz-value { font-size: 34px; font-weight: 800; overflow-wrap: anywhere; }
.pz-door { position: absolute; inset: 5px; border-radius: 8px; background: ${accent}; box-shadow: inset 0 0 0 4px ${tint(100)}, inset 0 0 0 6px var(--gp-surface); transform-origin: left; transition: transform .7s ease-in-out 1.4s; }
.pz-dial { position: absolute; left: 50%; top: 50%; width: 96px; height: 96px; margin: -48px; border-radius: 50%; background: radial-gradient(circle, ${accent} 0 13px, transparent 14px), linear-gradient(var(--gp-text), var(--gp-text)) 50% 6px / 6px 22px no-repeat, radial-gradient(circle, var(--gp-surface) 0 36px, transparent 37px), repeating-conic-gradient(from -2deg, var(--gp-text) 0 4deg, transparent 4deg 30deg), var(--gp-surface); }
.pz-bar { position: absolute; right: 14px; top: 50%; width: 9px; height: 44px; margin-top: -22px; border-radius: 5px; background: var(--gp-surface); }
@keyframes pz-dial { 0% { transform: none; } 35% { transform: rotate(200deg); } 65% { transform: rotate(70deg); } 100% { transform: rotate(310deg); } }
.pz-in:target .pz-dial { transform: rotate(310deg); animation: pz-dial 1.4s ease-in-out; }
.pz-in:target .pz-door { transform: rotateY(-82deg); }
.pz-in:target .pz-under { opacity: 1; }`,
  {
    heading: 'Crack the safe',
    body: 'Tap the dial. You have the touch',
    next: 'Turn the dial'
  },
  { playMs: 3400 }
)

const ticket = style(
  81,
  'tear-your-ticket',
  'Tear your ticket',
  'Tear off the stub and the ticket shows what it is worth.',
  'Game',
  ['game', 'ticket', 'welcome offer'],
  played(`      <span class="pz-main"><i class="pz-admit">Admit one</i><span class="pz-worth">${value}</span></span>
      <span class="pz-stub"><i>Tear</i></span>`),
  `${one(300, 124)}
.pz-main, .pz-stub { position: absolute; top: 0; bottom: 0; background: #dd1d1d; color: #ffffff; }
.pz-main { left: 0; width: 212px; border-radius: 14px 0 0 14px; border-right: 3px dashed var(--gp-surface); }
.pz-stub { right: 0; width: 88px; border-radius: 0 14px 14px 0; transition: transform .6s ease-in, opacity .3s .4s; transform-origin: bottom left; }
.pz-stub i { position: absolute; inset: 0; font-style: normal; font-size: 20px; font-weight: 800; line-height: 124px; text-align: center; }
.pz-admit, .pz-worth { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 10px 14px; font-style: normal; text-align: center; transition: opacity .3s .6s; }
.pz-admit { font-size: 24px; font-weight: 800; }
.pz-worth { opacity: 0; font-size: 17px; font-weight: 700; line-height: 1.1; }
.pz-value { font-size: 36px; font-weight: 800; overflow-wrap: anywhere; }
.pz-play:hover .pz-stub { transform: rotate(3deg); }
.pz-in:target .pz-stub { transform: translate(46px, 40px) rotate(38deg); opacity: 0; }
.pz-in:target .pz-admit { opacity: 0; }
.pz-in:target .pz-worth { opacity: 1; }`,
  {
    heading: 'Tear your ticket',
    body: 'Every ticket here is a good one',
    next: 'Tear it for me'
  },
  { playMs: 2100 }
)

const claw = style(
  82,
  'claw-machine',
  'Claw machine',
  'The arcade claw that finally holds on.',
  'Game',
  ['game', 'arcade', 'welcome offer'],
  played(`      <span class="pz-glass"></span>
      <span class="pz-arm"><i class="pz-rope"></i><i class="pz-claw"></i><i class="pz-prize"></i></span>
      ${winCard}`),
  `${one(190, 200)}
.pz-in { overflow: hidden; border-radius: 16px; }
.pz-glass { position: absolute; inset: 0; border-radius: 16px; border: 7px solid ${accent}; border-bottom-width: 26px; background: radial-gradient(circle at 16% 100%, ${accent} 0 21px, transparent 22px), radial-gradient(circle at 82% 100%, ${accent} 0 21px, transparent 22px), radial-gradient(circle at 34% 102%, ${tint(45)} 0 21px, transparent 22px), radial-gradient(circle at 66% 102%, ${tint(45)} 0 21px, transparent 22px), ${tint(10)}; }
.pz-arm { position: absolute; left: 50%; top: -92px; width: 60px; height: 150px; margin-left: -30px; }
.pz-rope { position: absolute; left: 27px; top: 0; width: 6px; height: 112px; background: var(--gp-text); }
.pz-claw { position: absolute; left: 7px; top: 108px; width: 46px; height: 40px; border: 6px solid var(--gp-text); border-bottom-color: transparent; border-radius: 24px 24px 18px 18px; }
.pz-prize { position: absolute; left: 13px; top: 120px; width: 34px; height: 34px; border-radius: 50%; background: linear-gradient(#dd1d1d 50%, #ffffff 50%); box-shadow: 0 0 0 2px var(--gp-text); transform: translateY(92px); }
@keyframes pz-grab { 0% { transform: none; } 45%, 58% { transform: translateY(92px); } 100% { transform: translateY(20px); } }
@keyframes pz-held { 0%, 0% { transform: translateY(92px); } 45%, 58% { transform: none; } 100% { transform: none; } }
.pz-in:target .pz-arm { transform: translateY(20px); animation: pz-grab 2s ease-in-out; }
.pz-in:target .pz-prize { transform: none; animation: pz-held 2s ease-in-out; }
${win}
.pz-in:target > .pz-win { transition-delay: 2s; }`,
  {
    heading: 'Grab a prize',
    body: 'This claw does not let go',
    next: 'Drop the claw'
  },
  { playMs: 3300 }
)

const rings = pickOne(
  83,
  'ring-toss',
  'Ring toss',
  'Three pegs, one ring. They choose where it lands.',
  'star',
  3,
  [86, 150],
  'pop',
  {
    heading: 'Ring a peg',
    body: 'Pick a peg and we throw the ring',
    next: 'Toss it for me'
  },
  {
    css: `.pz-art, .pz-in:target .pz-art { background: none; -webkit-mask: none; mask: none; transform: none; opacity: 1; }
.pz-in::before { content: ""; position: absolute; left: 34px; bottom: 12px; width: 18px; height: 92px; border-radius: 9px 9px 0 0; background: ${accent}; }
.pz-in::after { content: ""; position: absolute; left: 6px; right: 6px; bottom: 0; height: 18px; border-radius: 50%; background: ${accent}; }
.pz-art { z-index: 1; }
.pz-art::before { content: ""; position: absolute; left: 11px; top: 6px; width: 64px; height: 26px; border-radius: 50%; border: 8px solid ${tint(45)}; transition: transform .55s cubic-bezier(.4,0,.7,1), border-color .2s; }
.pz-in:target .pz-art::before { transform: translateY(98px); border-color: #dd1d1d; }
.pz-in:target > .pz-win { top: 34%; transition-delay: .7s; }`
  }
)

const card = [4, 17, 33, 48, 61, 9, 22, 0, 52, 70, 12, 28, 39, 55, 74]
const bingo = style(
  84,
  'bingo',
  'Bingo',
  'One square left on the line. They get to call it.',
  'Game',
  ['game', 'numbers', 'welcome offer'],
  `<div class="pz-stage"><div class="pz-sheet">${card
    .map((n, i) =>
      i === 7
        ? `<div class="pz-num pz-card"><a href="#pz-1"></a><div class="pz-in" id="pz-1"><span class="pz-art">36</span></div></div>`
        : `<span class="pz-num${i >= 5 && i < 10 ? ' pz-done' : ''}">${n}</span>`
    )
    .join('')}</div>
${winCard}</div>`,
  `.pz-stage { position: relative; }
.pz-sheet { display: grid; grid-template-columns: repeat(5, 52px); gap: 6px; justify-content: center; }
.pz-num { position: relative; height: 52px; border-radius: 10px; background: ${tint(12)}; font-size: 19px; font-weight: 800; line-height: 52px; text-align: center; }
.pz-done { background: ${accent}; color: var(--gp-surface); border-radius: 50%; }
.pz-card { background: transparent; box-shadow: inset 0 0 0 3px ${accent}; }
.pz-card a { position: absolute; inset: 0; z-index: 2; }
.pz-art { position: absolute; inset: 0; border-radius: 10px; }
.pz-in:target .pz-art { border-radius: 50%; background: #dd1d1d; color: #ffffff; }
${stageWin}
.gros-root.gros-revealed .pz-stage > .pz-win { transition-delay: .7s; }`,
  {
    heading: 'One square to bingo',
    body: 'Tap number 36 and call it',
    next: 'Bingo'
  },
  { playMs: 2000 }
)

const calendar = pickOne(
  85,
  'holiday-calendar',
  'Holiday calendar',
  'A calendar full of little doors. For December.',
  'star',
  12,
  [62, 52],
  'swing',
  {
    heading: 'Open a little door',
    body: 'Pick your favorite number',
    next: 'Open one for me'
  },
  {
    label: (i) => String([7, 12, 3, 10, 1, 9, 5, 11, 8, 2, 6, 4][i]),
    css: `.pz-set { display: grid; grid-template-columns: repeat(4, 62px); gap: 8px; }
.pz-in { border-radius: 8px; background: ${tint(20)}; }
.pz-art { -webkit-mask: none; mask: none; border-radius: 8px; }
.pz-card:hover .pz-art { transform: none; }
.pz-label { position: absolute; inset: 0; font-size: 21px; font-weight: 800; line-height: 52px; text-align: center; color: var(--gp-surface); }
.pz-in:target .pz-label { opacity: 0; }`
  }
)

const slide = style(
  86,
  'slide-puzzle',
  'Slide puzzle',
  'One tile out of place. One tap puts it right.',
  'Game',
  ['game', 'puzzle', 'welcome offer'],
  `<div class="pz-stage"><div class="pz-frame">${[1, 2, 3, 4, 5, 6, 7].map((n) => `<span class="pz-tile">${n}</span>`).join('')}<span class="pz-gap"></span><div class="pz-card"><a href="#pz-1"></a><div class="pz-in" id="pz-1"><span class="pz-tile pz-last">8</span></div></div></div>
${winCard}</div>`,
  `.pz-stage { position: relative; }
.pz-frame { display: grid; grid-template-columns: repeat(3, 58px); grid-auto-rows: 58px; gap: 5px; width: max-content; margin: 0 auto; padding: 7px; border-radius: 14px; background: ${tint(18)}; }
.pz-tile { display: block; height: 58px; border-radius: 9px; background: ${accent}; color: var(--gp-surface); font-size: 25px; font-weight: 800; line-height: 58px; text-align: center; }
.pz-card { position: relative; }
.pz-card a { position: absolute; inset: 0; z-index: 2; }
.pz-last { transition: transform .4s; }
.pz-card:hover .pz-last { transform: translateX(-6px); }
.pz-in:target .pz-last { transform: translateX(-63px); background: #dd1d1d; color: #ffffff; }
${stageWin}
.gros-root.gros-revealed .pz-stage > .pz-win { transition-delay: .7s; }`,
  {
    heading: 'One move to go',
    body: 'Slide the last tile into place',
    next: 'Slide it for me'
  },
  { playMs: 2000 }
)

const hoop = style(
  87,
  'basketball-shot',
  'Basketball shot',
  'One tap, nothing but net. For sport and streetwear.',
  'Game',
  ['game', 'sport', 'welcome offer'],
  played(`      <span class="pz-glass"></span><span class="pz-net"></span><span class="pz-ball"></span><span class="pz-rim"></span>
      ${winCard}`),
  `${one(210, 200)}
.pz-glass { position: absolute; left: 45px; top: 0; width: 120px; height: 78px; border-radius: 8px; border: 5px solid ${accent}; background: linear-gradient(${accent}, ${accent}) 50% 34px / 44px 4px no-repeat, ${tint(10)}; }
.pz-net { position: absolute; left: 76px; top: 66px; width: 58px; height: 44px; background: repeating-linear-gradient(60deg, transparent 0 8px, var(--gp-text) 8px 10px), repeating-linear-gradient(-60deg, transparent 0 8px, var(--gp-text) 8px 10px); clip-path: polygon(0 0, 100% 0, 80% 100%, 20% 100%); opacity: .6; }
.pz-rim { position: absolute; left: 71px; top: 62px; width: 68px; height: 7px; border-radius: 4px; background: #dd1d1d; }
.pz-ball { position: absolute; left: 77px; top: 140px; width: 56px; height: 56px; ${paint('ball')} background: var(--gp-text); }
@keyframes pz-shot { 0% { transform: none; } 45% { transform: translateY(-146px) scale(.8) rotate(-180deg); } 62% { transform: translateY(-96px) scale(.72) rotate(-240deg); } 100% { transform: translateY(0) scale(.72) rotate(-300deg); } }
.pz-in:target .pz-ball { transform: translateY(0) scale(.72); animation: pz-shot 1.2s ease-in-out; }
${win}
.pz-in:target > .pz-win { transition-delay: 1.1s; }`,
  {
    heading: 'Make the shot',
    body: 'Tap the ball. Nothing but net',
    next: 'Shoot'
  },
  { playMs: 2500 }
)

const maze = style(
  88,
  'maze',
  'Maze',
  'A tap sends the ball through the maze to the way out.',
  'Game',
  ['game', 'maze', 'welcome offer'],
  played(`      <span class="pz-walls"></span><span class="pz-dot"></span>
      ${winCard}`),
  `${one(192, 192)}
.pz-walls { position: absolute; inset: 0; ${paint('maze')} }
.pz-dot { position: absolute; left: 4px; top: 16px; width: 16px; height: 16px; border-radius: 50%; background: #dd1d1d; }
@keyframes pz-run { 0% { transform: none; } 22% { transform: translate(150px, 0); } 27% { transform: translate(150px, 36px); } 45% { transform: translate(18px, 36px); } 50% { transform: translate(18px, 72px); } 68% { transform: translate(150px, 72px); } 73% { transform: translate(150px, 108px); } 88% { transform: translate(18px, 108px); } 92% { transform: translate(18px, 144px); } 100% { transform: translate(172px, 144px); } }
.pz-in:target .pz-dot { transform: translate(172px, 144px); animation: pz-run 2.6s linear; }
${win}
.pz-in:target > .pz-win { transition-delay: 2.6s; }`,
  {
    heading: 'Find the way out',
    body: 'Tap the ball and it runs for you',
    next: 'Let it run'
  },
  { playMs: 3900 }
)

const fish = pickOne(
  89,
  'go-fishing',
  'Go fishing',
  'Four fish, one hook. For outdoor, pet and food stores.',
  'fish',
  4,
  [104, 62],
  'lift',
  {
    heading: 'Hook a fish',
    body: 'Pick one and see what you caught',
    next: 'Hook one for me'
  },
  {
    css: `.pz-set { display: grid; grid-template-columns: repeat(2, 104px); gap: 22px 40px; padding: 12px 0; }
.pz-card:nth-child(even) .pz-in { transform: scaleX(-1); }
.pz-card:nth-child(even) .pz-win { transform: translate(-50%, -50%) scale(0); }
.pz-card:nth-child(even) .pz-in:target > .pz-win { transform: translate(-50%, -50%) scale(-1, 1); }
.pz-art { -webkit-mask-size: 104px; mask-size: 104px; }
.pz-in::before { content: ""; position: absolute; left: 8px; bottom: 60%; width: 3px; height: 52px; background: var(--gp-text); transform: scaleY(0); transform-origin: top; transition: transform .3s; }
.pz-in:target::before { transform: scaleY(1); }
.pz-in:target .pz-art { transform: translateY(-8px) rotate(24deg); }
.pz-in:target > .pz-win { top: 78%; }`
  }
)

const quizzes: SplitStyle[] = [
  quiz(
    91,
    'you-decide',
    'You decide',
    'Visitors vote on what you make next. You see every vote.',
    'You decide',
    'Your vote goes straight to our team',
    [
      {
        text: 'What should we make next?',
        options: ['A new color', 'A new size', 'A bundle', 'Something new']
      }
    ],
    'tiles'
  ),
  quiz(
    92,
    'rank-your-top-3',
    'Rank your top 3',
    'Their first, second and third reason to buy, in three taps.',
    'Your top 3',
    'So we talk about what you care about',
    [
      {
        text: 'What matters most to you?',
        options: ['Quality', 'Price', 'Speed', 'Style']
      },
      {
        text: 'What comes second?',
        options: ['Quality', 'Price', 'Speed', 'Style']
      },
      {
        text: 'And third?',
        options: ['Quality', 'Price', 'Speed', 'Style']
      }
    ],
    'rank'
  ),
  quiz(
    93,
    'quick-yes-or-no',
    'Quick yes or no',
    'Three yes or no questions that show their taste.',
    'Yes or no?',
    'Three taps and we know your taste',
    [
      { text: 'Do you like bold colors?', options: ['Yes', 'No'] },
      { text: 'Do you like trying new things?', options: ['Yes', 'No'] },
      { text: 'Do you often buy gifts?', options: ['Yes', 'No'] }
    ],
    'versus'
  ),
  quiz(
    94,
    'birthday-club',
    'Birthday club',
    'Saves their birthday month, ready for a birthday email.',
    'Birthday club',
    'One tap, so we remember it',
    [
      {
        text: 'When is your birthday?',
        options: [
          'January',
          'February',
          'March',
          'April',
          'May',
          'June',
          'July',
          'August',
          'September',
          'October',
          'November',
          'December'
        ]
      }
    ]
  )
]

const offers: SplitStyle[] = [
  style(
    95,
    'first-dibs',
    'First dibs',
    'For drops and restocks: join and hear about them by email.',
    'Sign-up',
    ['drops', 'restock', 'welcome offer'],
    '<div class="pz-bell"></div>',
    `.pz-bell { width: 104px; height: 104px; margin: 0 auto; ${paint('bell')} }`,
    {
      heading: 'Join the list and get',
      body: 'Hear about new things by email',
      next: 'Count me in'
    }
  ),
  style(
    96,
    'full-screen-welcome',
    'Full-screen welcome',
    'Your offer over the whole page. One big moment.',
    'Sign-up',
    ['welcome offer', 'full screen'],
    quiet,
    quietCss,
    {
      heading: 'Welcome. Here is',
      body: 'A small hello from us to you',
      next: 'Claim it'
    },
    { look: 'full' }
  )
]

/** In the order the library shows them, after the first ones. */
export const moreStyles: readonly SplitStyle[] = [
  rps,
  toe,
  safe,
  ticket,
  cracker,
  ribbon,
  claw,
  striker,
  darts,
  hoop,
  sticker,
  pair,
  tarot,
  moles,
  drops,
  scramble,
  spot,
  race,
  mines,
  higher,
  clock,
  cold,
  roulette,
  rings,
  bingo,
  calendar,
  slide,
  maze,
  fish,
  ...quizzes,
  ...offers
]
