import { z } from 'zod'

/**
 * POP-FROM-001: how a popup made from a link or a picture is arranged. It
 * holds only choices from short fixed lists, never a stranger's markup, so
 * such a popup plays, signs people up, fits a phone and goes live exactly
 * like every other one in the split layout. Popups without it are
 * unchanged.
 */
export const photoPlaces = ['left', 'right', 'top', 'behind'] as const
export type PhotoPlace = (typeof photoPlaces)[number]

export const buttonShapes = ['square', 'soft', 'pill'] as const

export const popupLook = z
  .object({
    photo: z.enum(photoPlaces),
    align: z.enum(['left', 'center']),
    headline: z.enum(['normal', 'large']),
    caps: z.boolean(),
    /** The shape of the button; the fields beside it follow. */
    button: z.enum(buttonShapes),
    /** The email field is on the first page, not behind an offer page. */
    opensOnEmail: z.boolean(),
    /** The style's own drawing (a ticket, a gift) is left out. */
    plain: z.boolean()
  })
  .strict()
export type PopupLook = z.infer<typeof popupLook>

/** Whether the email field is on the first page; questions come before it. */
export const opensOnEmail = (content: {
  look?: PopupLook
  questions: readonly unknown[]
}) => content.look?.opensOnEmail === true && content.questions.length === 0

/** The slot whose words greet a shopper on the first page. */
export const openingSlot = (content: Parameters<typeof opensOnEmail>[0]) =>
  opensOnEmail(content) ? ('signupHeading' as const) : ('heading' as const)

/** The look on the popup's root element. */
export const lookAttributes = (look?: PopupLook | null) =>
  look
    ? ` data-photo="${look.photo}" data-align="${look.align}" data-headline="${look.headline}"${look.caps ? ' data-caps="on"' : ''} data-shape="${look.button}"`
    : ''

const fieldRadius = { square: 0, soft: 8, pill: 999 } as const

/** After the split layout's own styles. */
export function lookStyles(look?: PopupLook | null): string {
  if (!look) return ''
  const root = '.gros-split'
  const onPhoto = `${root} .gros-has-media .gros-close { background: var(--gp-surface); }`
  const photo: Record<PhotoPlace, string> = {
    left: '',
    right: `
@media (min-width: 601px) {
  ${root} .gros-dialog.gros-has-media { flex-direction: row-reverse; }
  ${onPhoto}
}`,
    top: `
${onPhoto}
${root}[data-photo] .gros-dialog.gros-has-media { flex-direction: column; max-width: 560px; height: auto; min-height: 0; max-height: calc(100vh - 32px); }
${root}[data-photo] .gros-media { display: block; flex: 0 0 200px; height: 200px; max-height: 200px; min-height: 0; }
${root}[data-photo] .gros-media + .gros-accent-bar { display: none; }
${root}[data-photo].gros-fit-media .gros-media { flex-basis: 120px; height: 120px; }
${root}[data-photo].gros-fit-nomedia .gros-media { display: none; }
@media (max-width: 600px) {
  ${root}[data-photo] .gros-dialog.gros-has-media { max-width: none; max-height: 92vh; }
  ${root}[data-photo] .gros-media { flex-basis: 150px; height: 150px; }
  ${root}[data-photo] .gros-has-media .gros-body { padding-top: 24px; }
}`,
    // The words sit on their own solid card: they read on any photo.
    behind: `
${onPhoto}
${root}[data-photo] .gros-dialog.gros-has-media { max-width: 900px; height: auto; min-height: min(520px, calc(100vh - 32px)); flex-direction: row; align-items: center; justify-content: center; }
${root}[data-photo] .gros-media { display: block; position: absolute; inset: 0; height: auto; max-height: none; min-height: 0; }
${root}[data-photo] .gros-media + .gros-accent-bar { display: none; }
${root}[data-photo] .gros-has-media .gros-body { position: relative; flex: 0 1 460px; margin: 28px; background: var(--gp-surface); border-radius: 12px; }
@media (max-width: 600px) {
  ${root}[data-photo] .gros-dialog.gros-has-media { max-width: none; max-height: 92vh; }
  ${root}[data-photo] .gros-has-media .gros-body { margin: 56px 14px 20px; padding: 24px 16px 16px; }
}`
  }
  const left =
    look.align === 'left'
      ? `
${root}[data-align="left"] .gros-body { text-align: left; }
${root}[data-align="left"] .gros-logo-wrap { width: 100%; max-width: 440px; margin-left: auto; margin-right: auto; }
${root}[data-align="left"] .gros-text, ${root}[data-align="left"] .gros-form, ${root}[data-align="left"] .gros-form .gros-button, ${root}[data-align="left"] .gros-step > .gros-button, ${root}[data-align="left"] .gros-input, ${root}[data-align="left"] .gros-options, ${root}[data-align="left"] .gros-question-progress { margin-left: 0; margin-right: 0; }
${root}[data-align="left"] .gros-form { text-align: left; }
${root}[data-align="left"] .gros-no, ${root}[data-align="left"] .gros-back { margin-left: 0; padding-left: 0; }
${root}[data-align="left"] .gros-form ~ .gros-no { margin-top: 4px; }`
      : ''
  const large =
    look.headline === 'large'
      ? `
@media (min-width: 861px) {
  ${root}[data-headline="large"]:not(.gros-fit-tight) .gros-accent { font-size: 58px; line-height: 1.02; }
  ${root}[data-headline="large"]:not(.gros-fit-tight) .gros-accent.gros-long { font-size: 42px; }
}
@media (max-width: 600px) {
  ${root}[data-headline="large"]:not(.gros-fit-tight) .gros-accent { font-size: 42px; }
  ${root}[data-headline="large"]:not(.gros-fit-tight) .gros-accent.gros-long { font-size: 31px; }
}`
      : ''
  const radius = fieldRadius[look.button]
  return `${photo[look.photo]}${left}${large}${
    look.caps
      ? `\n${root}[data-caps] .gros-title { text-transform: uppercase; }`
      : ''
  }
${root}[data-shape] .gros-text + .gros-q .gros-question { margin-top: 18px; }
${root}[data-shape] .gros-input, ${root}[data-shape] .gros-option { border-radius: ${radius}px; }`
}
