import type { CompiledTemplate } from './compile'
import type { PopupContent } from './content'

/** Every page a popup can have, in the order a shopper meets them. */
export const popupStepNames = [
  'hook',
  'game',
  'won',
  'ask',
  'signup',
  'phone',
  'success'
] as const
export type PopupStep = (typeof popupStepNames)[number]

export const isPopupStep = (step: string): step is PopupStep =>
  (popupStepNames as readonly string[]).includes(step)

/** A page in the owner's words; the last one is named after its code. */
export const stepLabel = (step: PopupStep, hasCode: boolean) =>
  ({
    hook: 'Offer',
    game: 'Game',
    won: 'Reward',
    ask: 'Questions',
    signup: 'Email',
    phone: 'Phone',
    success: hasCode ? 'Your code' : 'Thanks'
  })[step]

/**
 * The pages in a finished popup document, read from the document itself, so
 * a picture anywhere can be walked without its template.
 */
export function documentSteps(document: string): PopupStep[] {
  const markup = document.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
  return popupStepNames.filter((step) =>
    markup.includes(`data-gros-section="${step}"`)
  )
}

/**
 * The pages this popup has. `hook`, `won` and `phone` belong to the split
 * layout (POP-SPLIT-001); other styles keep game, questions, email, thanks.
 */
export function popupSteps(
  template: Pick<CompiledTemplate, 'interaction' | 'layout'>,
  content: Pick<PopupContent, 'questions' | 'sms'>
): PopupStep[] {
  const split = template.layout === 'split'
  const game = template.interaction.kind === 'reveal'
  const asks = content.questions.length > 0
  return popupStepNames.filter((step) => {
    switch (step) {
      case 'hook':
        return split && !game && !asks
      case 'game':
        return game
      case 'won':
        return split && game
      case 'ask':
        return asks
      case 'phone':
        return split && content.sms.enabled
      default:
        return true
    }
  })
}
