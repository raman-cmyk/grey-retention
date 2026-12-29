import type { TemplateSchema } from '../compile'

/**
 * POP-SPLIT-001: the first three styles in the owner's own layout
 * (`../split`): a card pick, a quick quiz and a plain offer. The layout
 * draws the pages; a style brings its game and its words. Equal to the
 * migration's seed (`features/popups/seed.test.ts`).
 */
export type SplitStyle = {
  id: string
  slug: string
  title: string
  description: string
  category: string
  tags: string[]
  html: string
  css: string
  schema: TemplateSchema
}

const card = (n: number) => `  <div class="pk-card">
    <a href="#pk-${n}"></a>
    <div class="pk-in" id="pk-${n}">
      <span class="pk-back">?</span>
      <span class="pk-front"><b class="pk-value">10%</b> <span class="pk-off">Off</span></span>
    </div>
  </div>`

export const pickCardHtml = `<div class="pk-grid">
${[1, 2, 3, 4, 5, 6].map(card).join('\n')}
</div>`

export const pickCardCss = `.pk-grid { display: grid; grid-template-columns: repeat(3, 78px); gap: 10px; justify-content: center; }
.pk-card { position: relative; height: 92px; perspective: 600px; }
.pk-card a { position: absolute; inset: 0; z-index: 1; }
.pk-in { position: absolute; inset: 0; transform-style: preserve-3d; transition: transform .6s cubic-bezier(.2,.7,.2,1); }
.pk-back, .pk-front { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; border-radius: 9px; border: 1.5px solid #dd1d1d; backface-visibility: hidden; text-align: center; }
.pk-back { font-size: 34px; font-weight: 800; color: #dd1d1d; box-shadow: inset 0 0 20px rgba(221,29,29,.18); }
.pk-front { transform: rotateY(180deg); background: #dd1d1d; color: #ffffff; font-size: 15px; font-weight: 700; line-height: 1.1; padding: 6px; }
.pk-value { font-size: 22px; font-weight: 800; }
.pk-in:target { transform: rotateY(180deg); }`

const mark = '<div class="sp-none" aria-hidden="true"></div>'
const markCss = '.sp-none { display: none; }'

export const splitStyles: readonly SplitStyle[] = [
  {
    id: 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0101',
    slug: 'pick-a-card',
    title: 'Pick a card',
    description:
      'One tap turns a card over and shows the reward. Then the email, the phone number and a welcome, one per page.',
    category: 'Game',
    tags: ['game', 'cards', 'welcome offer', 'photo'],
    html: pickCardHtml,
    css: pickCardCss,
    schema: {
      colors: [
        { literal: '#dd1d1d', slot: 'primary' },
        { literal: '#ffffff', slot: 'onPrimary' }
      ],
      texts: [
        { className: 'pk-value', slot: 'offerValue' },
        { className: 'pk-off', slot: 'offerSuffix' }
      ],
      nextClass: null,
      layout: 'split',
      copy: {
        heading: 'Try your luck',
        body: 'Flip a card below and see what you get'
      }
    }
  },
  {
    id: 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0102',
    slug: 'quick-quiz',
    title: 'Quick quiz',
    description:
      'One question at a time, then the reward. Every answer goes to Klaviyo with the sign-up.',
    category: 'Questions',
    tags: ['questions', 'quiz', 'first-party data', 'photo'],
    html: mark,
    css: markCss,
    schema: {
      colors: [],
      texts: [],
      nextClass: null,
      layout: 'split',
      copy: {
        heading: 'Quick question',
        body: 'Answer and we send you the right things'
      }
    }
  },
  {
    id: 'c1a7e5d0-3b42-4f6e-9a18-5d2c7b9e0103',
    slug: 'welcome-offer',
    title: 'Welcome offer',
    description:
      'The offer, big and simple, beside your photo. One button to claim it.',
    category: 'Sign-up',
    tags: ['welcome offer', 'photo'],
    html: mark,
    css: markCss,
    schema: {
      colors: [],
      texts: [],
      nextClass: null,
      layout: 'split',
      copy: { heading: 'Welcome', body: 'A thank you for stopping by' }
    }
  }
]
