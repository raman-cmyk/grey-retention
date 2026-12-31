import type { CompiledTemplate } from './compile'
import type { PopupContent } from './content'
import { escapeAttr } from './escape'
import type { EditorTab } from './panel'
import { imageSlots, textSlots } from './slots'

/**
 * POP-EDIT-001: what the owner can click in the editor's preview, and where
 * each thing is changed. Only the editor's own preview carries this map; the
 * popup on the store never does.
 */
export const editSlots = [
  ...textSlots,
  ...imageSlots,
  'privacyUrl',
  'question',
  'reward'
] as const
export type EditSlot = (typeof editSlots)[number]

type Pair = readonly [selector: string, slot: EditSlot]

/** Every clickable part, the most precise first. */
export function editMap(
  template: Pick<CompiledTemplate, 'boundSlots' | 'layout' | 'interaction'>,
  content: Pick<PopupContent, 'questions'>
): Pair[] {
  const split = template.layout === 'split'
  // After a game or questions, the email page has words of its own.
  const prior =
    split ||
    template.interaction.kind === 'reveal' ||
    content.questions.length > 0
  const title = split ? '.gros-title' : '.gros-heading'
  const on = (step: string, part: string) =>
    `[data-gros-section="${step}"] ${part}`
  const words =
    '.gros-text:not(.gros-already, .gros-confirm, .gros-spam, .gros-code *)'
  return [
    ...template.boundSlots.map((slot): Pair => [
      `[data-gros-bound="${slot}"]`,
      slot === 'offerValue' || slot === 'offerSuffix' ? 'reward' : slot
    ]),
    ['[data-gros-image="logo"], .gros-logo-wrap', 'logo'],
    ['[data-gros-image="image"], .gros-media', 'image'],
    ['.gros-privacy', 'privacyUrl'],
    [on('phone', '.gros-consent'), 'smsConsentText'],
    ['.gros-check span', 'smsConsentText'],
    ['.gros-consent', 'consentText'],
    ['.gros-reward, .gros-prize, .gros-code', 'reward'],
    [on('won', title), 'reward'],
    [on('phone', title), 'reward'],
    ['.gros-question', 'question'],
    ['label[for="gros-email"]', 'emailLabel'],
    [on('game', '.gros-hint'), 'gameHint'],
    [on('ask', '.gros-hint'), 'askHint'],
    [on('signup', title), prior ? 'signupHeading' : 'heading'],
    [on('signup', words), prior ? 'signupBody' : 'body'],
    [on('success', title), 'successHeading'],
    [on('success', words), 'successBody'],
    ...(['hook', 'game', 'ask'] as const).flatMap((step): Pair[] => [
      [on(step, title), 'heading'],
      [on(step, words), 'body']
    ])
  ]
}

const quiet =
  'cursor: pointer; outline: 2px solid color-mix(in srgb, currentColor 40%, transparent) !important;'

/** The preview's markup and styles with the map and a quiet hover outline. */
export function editable(
  { markup, styles }: { markup: string; styles: string },
  pairs: readonly Pair[]
) {
  const root = '.gros-root[data-edit] '
  const outlined = pairs
    .filter(([, slot]) => slot !== 'image')
    .map(([selector]) => selector)
    .join(', ')
  return {
    markup: markup.replace(
      ' data-mode="preview"',
      (mode) => `${mode} data-edit="${escapeAttr(JSON.stringify(pairs))}"`
    ),
    styles: `${styles}
${root}:is(${outlined}):hover:not(:has(.gros-privacy:hover)):not([data-gros-card] *, button, button *) { ${quiet} outline-offset: 4px !important; border-radius: 4px; }
${root}:is([data-gros-image="image"], .gros-media .gros-image):hover { cursor: pointer; outline: 3px solid #fff !important; outline-offset: -9px !important; }`
  }
}

/** The part of the editor and the field that change what was clicked. */
export function editTarget(
  slot: EditSlot,
  question = 0
): { tab: EditorTab; field: string } {
  switch (slot) {
    case 'logo':
    case 'image':
      return { tab: 'look', field: slot }
    case 'reward':
    case 'offerValue':
    case 'offerSuffix':
      return { tab: 'offer', field: 'offer' }
    case 'consentText':
    case 'smsConsentText':
    case 'privacyLabel':
    case 'privacyUrl':
      return { tab: 'rules', field: slot }
    case 'question':
      return { tab: 'words', field: `questions#${question}` }
    default:
      return { tab: 'words', field: slot }
  }
}

/** Go to a field of the open part; `questions#1` is the second question. */
export function focusField(name: string) {
  const [field, nth] = name.split('#')
  const controls = 'input,textarea,select,button'
  const box = document.querySelector<HTMLElement>(
    `[data-popup-field="${field}"]`
  )
  if (!box) return
  const row = nth && box.querySelectorAll<HTMLElement>('ol > li')[Number(nth)]
  // A folded question opens, and goes to its own text.
  if (row && !row.querySelector('input,textarea'))
    return row.querySelector('button')?.click()
  const words = row
    ? row.querySelector<HTMLElement>('input,textarea')
    : undefined
  const control =
    words ??
    (box.matches(`${controls},a[href]`)
      ? box
      : ([...box.querySelectorAll<HTMLElement>(controls)].find(
          (c) => !c.matches(':disabled')
        ) ?? box.querySelector<HTMLElement>('a[href]')))
  control?.scrollIntoView?.({ block: 'center' })
  control?.focus()
}
