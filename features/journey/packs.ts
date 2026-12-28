/**
 * FLOW-105: the design packs, as plain data. The owner chooses one look and
 * every email of every flow GROS builds after that follows it. `look` draws
 * the sample on the page; `guide` is what the owner's Claude is told
 * (features/journey/step.ts). A pack decides the ground, the headline, the
 * photo and the button; the colours, logo and photos stay the brand's own.
 */
export const packKeys = [
  'clean',
  'bold',
  'classic',
  'personal',
  'colorful',
  'photo'
] as const
export type PackKey = (typeof packKeys)[number]

export type PackLook = {
  ground: string
  ink: string
  align: 'center' | 'left'
  serif?: boolean
  /** The headline's size and line height, in pixels, and its weight. */
  headline: [size: number, line: number, weight: number]
  /** Where the photo sits; none: an email without one. */
  photo: 'first' | 'afterName' | 'last' | 'none'
  photoRadius: number
  tint: string
  otherTint: string
  shape: string
  button: string
  buttonInk: string
  buttonRadius: number
}
export type Pack = {
  key: PackKey
  name: string
  likes: [string, string, string]
  sample: { title: string; body: string }
  look: PackLook
  guide: string
  /**
   * This look has no large picture at the top, so a design is not asked to
   * keep the reference's one (features/client-design/engine.ts).
   */
  smallPictures?: true
}

export const packs: Pack[] = [
  {
    key: 'clean',
    name: 'Clean',
    likes: ['White space', 'Centered text', 'Round buttons'],
    sample: { title: 'Good to have you', body: 'Start with what people love.' },
    look: {
      ground: '#ffffff',
      ink: '#0f1410',
      align: 'center',
      headline: [22, 26, 600],
      photo: 'afterName',
      photoRadius: 12,
      tint: '#e3e6de',
      otherTint: '#d3d7cd',
      shape: '#5f665e',
      button: '#0f1410',
      buttonInk: '#ffffff',
      buttonRadius: 999
    },
    guide:
      'White ground with generous empty space. Everything is centered. A medium headline in the brand’s sans font, one picture with softly rounded corners, short text and one fully round button. No boxes, lines or second colour ground.'
  },
  {
    key: 'bold',
    name: 'Bold',
    likes: ['Dark colors', 'Big headlines', 'Few words'],
    sample: { title: 'Go all in', body: 'Made to keep up.' },
    look: {
      ground: '#0f1410',
      ink: '#ffffff',
      align: 'left',
      headline: [32, 32, 600],
      photo: 'last',
      photoRadius: 0,
      tint: '#3f463e',
      otherTint: '#5f665e',
      shape: '#ffffff',
      button: '#ffffff',
      buttonInk: '#0f1410',
      buttonRadius: 0
    },
    guide:
      'Dark ground: the brand’s darkest colour, or near black when it has none, with light text that keeps strong contrast. A very large, heavy, left-aligned headline comes before the picture. As few words as possible, square corners and a light square button.'
  },
  {
    key: 'classic',
    name: 'Classic',
    likes: ['Warm colors', 'Serif headlines', 'Calm words'],
    sample: { title: 'Made to be kept', body: 'Take your time.' },
    look: {
      ground: '#f6f1e7',
      ink: '#2b2620',
      align: 'left',
      serif: true,
      headline: [24, 29, 400],
      photo: 'afterName',
      photoRadius: 0,
      tint: '#e2d8c6',
      otherTint: '#d2c4ab',
      shape: '#8a7a62',
      button: '#2b2620',
      buttonInk: '#f6f1e7',
      buttonRadius: 4
    },
    guide:
      'A warm, pale ground such as cream or sand from the brand’s palette, with dark warm text. Left-aligned serif headline of normal weight: the brand’s own serif when it has one, else Georgia. Square picture, calm full sentences and a dark button with barely rounded corners.'
  },
  {
    key: 'personal',
    name: 'Personal',
    likes: ['Plain letters', 'Few photos', 'Friendly words'],
    sample: {
      title: 'Hi, glad you are here',
      body: 'Not sure where to start? Tell me what you are looking for and I will help you pick your first order.'
    },
    look: {
      ground: '#ffffff',
      ink: '#0f1410',
      align: 'left',
      headline: [20, 26, 600],
      photo: 'none',
      photoRadius: 0,
      tint: '#f2f3f0',
      otherTint: '#f2f3f0',
      shape: '#f2f3f0',
      button: '#e3e6de',
      buttonInk: '#0f1410',
      buttonRadius: 6
    },
    guide:
      'Reads like a letter from one person at the store. White ground, plain left-aligned text at reading size, a small headline and no hero, banner or lifestyle picture. Show only the product picture the flow asks for, small. A quiet, light button. Write in a friendly first person, and never invent a name, a founder story or a fact about the sender.',
    smallPictures: true
  },
  {
    key: 'colorful',
    name: 'Colorful',
    likes: ['Strong color', 'Playful words', 'Round shapes'],
    sample: { title: 'Hello, you', body: 'Good things are here.' },
    look: {
      ground: '#2f4bd8',
      ink: '#ffffff',
      align: 'center',
      headline: [28, 31, 600],
      photo: 'afterName',
      photoRadius: 28,
      tint: '#ffc94d',
      otherTint: '#8fa0f5',
      shape: '#1b2c86',
      button: '#ffc94d',
      buttonInk: '#0f1410',
      buttonRadius: 999
    },
    guide:
      'The brand’s strongest colour fills the ground and a second brand colour marks the picture’s ground and the button. Centered text with strong contrast, a big friendly headline, very round picture corners and a fully round button. Playful, light words. Use flat colours only: no gradients.'
  },
  {
    key: 'photo',
    name: 'Photo first',
    likes: ['Large photos', 'Small text', 'Thin details'],
    sample: { title: 'The one to see', body: 'Up close.' },
    look: {
      ground: '#edeff2',
      ink: '#1c2733',
      align: 'left',
      headline: [18, 22, 500],
      photo: 'first',
      photoRadius: 0,
      tint: '#9fb0bf',
      otherTint: '#c3ced8',
      shape: '#1c2733',
      button: '#1c2733',
      buttonInk: '#ffffff',
      buttonRadius: 2
    },
    guide:
      'The picture leads: edge to edge and as large as the layout allows, above everything but the logo. A pale, cool or neutral ground from the brand’s palette. A small, medium-weight headline and very little small text, left-aligned, with a compact button with almost square corners.'
  }
]

export const packOf = (key: unknown) =>
  packs.find((pack) => pack.key === key) ?? null
