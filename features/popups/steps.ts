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

/**
 * The pages this popup has. `hook`, `won` and `phone` belong to the split
 * layout (POP-SPLIT-001); other styles keep game, questions, email, thanks.
 */
export function popupSteps(
  template: Pick<CompiledTemplate, 'interaction' | 'layout'>,
  content: Pick<PopupContent, 'questions' | 'sms' | 'look'>
): PopupStep[] {
  const split = template.layout === 'split'
  const game = template.interaction.kind === 'reveal'
  const asks = content.questions.length > 0
  return popupStepNames.filter((step) => {
    switch (step) {
      case 'hook':
        return split && !game && !asks && !content.look?.opensOnEmail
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
