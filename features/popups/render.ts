import type { CompiledTemplate } from './compile'
import type { SiteTokens } from '@/features/design-engine/tokens'
import { brandDesignStyles } from './design'
import type { Question } from './content'
import { escapeAttr, escapeText } from './escape'
import { colorVar } from './css'
import { popupRuntime } from './runtime'
import { lookAttributes, lookStyles, type PopupLook } from './look'
import { splitMarkup, splitStyles } from './split'
import {
  questionProgressMarkup,
  questionProgressStyles,
  removeLegacyQuestionDecoration
} from './question-progress'
import { colorSlots, textSlots, type SlotValues, type TextSlot } from './slots'

/**
 * POP-001: renders a popup (template + brand values) into the document
 * that runs in its sandboxed frame. Used for the admin's preview, the
 * owner's preview and the storefront embed, so all three show the same
 * thing. Isomorphic and pure: the owner's editor re-renders as they type.
 *
 * The frame is always `sandbox="allow-scripts"` without same-origin, and
 * the document's own CSP lets only the reviewed runtime run (by hash),
 * loads pictures and fonts over https only, and blocks forms, frames,
 * network requests and `<base>`.
 */

/** SHA-256 of `popupRuntime` (base64). `runtime.test.ts` keeps it equal. */
export const runtimeHash = 'sha256-LqpZySYm+HTsWmUwqfVUyxCJpxjvmRtLJTZAIL7pW3Y='

export type FontFace = {
  family: string
  url: string
  weight: number
  italic: boolean
}

export type RenderOptions = {
  brandName: string
  /** The visitor sees the reward and the code only when the owner chose an approved offer. */
  offer: { label: string } | null
  /** When there is no approved offer: the preview's placeholder text. */
  placeholder: boolean
  sms: boolean
  fontFaces?: FontFace[]
  design?: SiteTokens
  /** First-party data: questions asked before the sign-up (none by default). */
  questions?: Question[]
  /** The approved code appears after sign-up only when shown on screen (unset: sent by email). */
  showCode?: boolean
  /** The success step's close button (default "Close"). */
  doneLabel?: string
  /** Keep the picture's subject in view when it is cropped (percent). */
  imageFocus?: { x: number; y: number } | null
  /**
   * POP-IMG-101: a library photo not checked yet: shown whole ("contain")
   * on a soft panel of the brand's colour, never cropped.
   */
  imageWhole?: boolean
  /** POP-SPLIT-001: the offer's own words, for the split layout. */
  reward?: string | null
  /** The split layout's thank-you names the inbox when a code is emailed. */
  emailsCode?: boolean
  /** Another photo for the split layout's phone page. */
  phoneImage?: string | null
  /** POP-FROM-001: the arrangement of a popup made from a picture. */
  look?: PopupLook | null
  /** Previews are labelled outside the popup, never inside its design. */
  mode: 'preview' | 'live'
}

const fontStack = (family: string, fallback: string) =>
  family ? `"${family}", ${fallback}` : fallback
/** Fills `{{gros:slot}}` markers with escaped text. */
export function fillSlots(html: string, values: SlotValues) {
  const pictures = html.replace(
    /<img\b[^>]*data-gros-image="(logo|image)"[^>]*>/g,
    (tag, slot: 'logo' | 'image') => (values[slot] ? tag : '')
  )
  return pictures.replace(/\{\{gros:([A-Za-z]+)\}\}/g, (_, key: string) =>
    (['logo', 'image', ...textSlots] as readonly string[]).includes(key)
      ? escapeText(values[key as keyof SlotValues])
      : ''
  )
}

const closeIcon =
  '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>'

/** The popup's markup: GROS's shell around the template's layout. */
export function popupMarkup(
  template: CompiledTemplate,
  values: SlotValues,
  options: RenderOptions
) {
  const v = (k: TextSlot) => escapeText(values[k])
  const reveal =
    template.interaction.kind === 'reveal' ? template.interaction : null
  const nextClass = reveal?.nextClass ? ` ${escapeAttr(reveal.nextClass)}` : ''
  const rewardText = options.offer ? options.offer.label : ''
  const logo = template.boundImages?.includes('logo')
    ? ''
    : values.logo
      ? `<img class="gros-logo" src="${escapeAttr(values.logo)}" alt="${escapeAttr(options.brandName)}">`
      : `<p class="gros-brand">${escapeText(options.brandName)}</p>`
  if (template.layout === 'split')
    return `<div class="gros-root gros-split" data-layout="split"${template.play ? ` data-play="${template.play}"` : ''}${template.taps ? ` data-taps="${template.taps}"` : ''}${template.order ? ` data-order="${template.order.join(',')}"` : ''}${template.playMs ? ` data-play-ms="${template.playMs}"` : ''}${template.look ? ` data-look="${template.look}"` : ''}${lookAttributes(options.look)} data-picks="${reveal ? reveal.picks : 0}" data-reward="${escapeAttr(rewardText)}" data-sms="${options.sms ? 'on' : 'off'}" data-show-code="${options.showCode === true ? 'on' : 'off'}" data-mode="${options.mode}" data-step="">
<div class="gros-backdrop" data-gros-close="backdrop"></div>
<div class="gros-dialog${values.image ? ' gros-has-media' : ''}" role="dialog" aria-modal="true" aria-labelledby="gros-title" tabindex="-1">
<button class="gros-close" type="button" data-gros-close="dismiss" aria-label="Close">${closeIcon}</button>
${splitMarkup(
  template,
  values,
  {
    layout: fillSlots(template.html, values),
    logo,
    privacy: values.privacyUrl
      ? ` <a class="gros-privacy" href="#" data-gros-privacy>${v('privacyLabel')}</a>`
      : ''
  },
  {
    brandName: options.brandName,
    reward: options.reward ?? null,
    sms: options.sms,
    phoneImage: options.phoneImage ?? null,
    questions: (options.questions ?? []).slice(0, 4),
    showCode: options.showCode === true,
    doneLabel: options.doneLabel || 'Close',
    emailsCode: options.emailsCode === true,
    emailFirst: options.look?.opensOnEmail === true,
    plain: options.look?.plain === true
  }
)}
</div>
</div>`
  const image =
    !template.boundImages?.includes('image') && values.image
      ? `<div class="gros-media"><img class="gros-image" src="${escapeAttr(values.image)}" alt=""></div>`
      : ''
  const privacy = values.privacyUrl
    ? ` <a class="gros-privacy" href="#" data-gros-privacy>${v('privacyLabel')}</a>`
    : ''
  const smsFields = options.sms
    ? `<label class="gros-label" for="gros-phone">Phone number (optional)</label>
<input class="gros-input" id="gros-phone" type="tel" autocomplete="tel" inputmode="tel" aria-describedby="gros-phone-error">
<p class="gros-field-error" id="gros-phone-error" hidden></p>
<label class="gros-check"><input id="gros-sms" type="checkbox"> <span>${v('smsConsentText')}</span></label>`
    : ''
  const game = reveal
    ? `<section class="gros-step" data-gros-section="game">
<h2 class="gros-heading" id="gros-title"${template.boundSlots.includes('heading') ? ' hidden' : ''}>${v('heading')}</h2>
${template.boundSlots.includes('body') ? '' : `<p class="gros-text">${v('body')}</p>`}
<p class="gros-hint">${v('gameHint')}</p>
<div class="gros-tpl">${fillSlots(template.html, values)}</div>
<button class="gros-button gros-next${nextClass}" type="button"${reveal.nextClass ? '' : ' hidden'}>${v('nextLabel')}</button>
</section>`
    : ''
  const questions = (options.questions ?? []).slice(0, 4)
  const asks = questions.length > 0
  const prior = !!reveal || asks
  const signupHeadingId = prior ? 'gros-signup-title' : 'gros-title'
  const layout = `<div class="gros-tpl">${fillSlots(template.html, values)}</div>`
  const questionHtml = fillSlots(
    removeLegacyQuestionDecoration(template.html),
    values
  )
  const questionLayout = questionHtml.trim()
    ? `<div class="gros-tpl">${questionHtml}</div>`
    : ''
  // The template's layout shows on the first step: the game, else the
  // questions, else the sign-up itself.
  const ask = asks
    ? `<section class="gros-step" data-gros-section="ask" hidden>
<h2 class="gros-heading" id="${reveal ? 'gros-ask-title' : 'gros-title'}">${v('heading')}</h2>
${template.boundSlots.includes('body') ? '' : `<p class="gros-text">${v('body')}</p>`}
${reveal ? '' : questionLayout}
${questionProgressMarkup(questions.length)}
${questions
  .map(
    (
      q,
      i
    ) => `<div class="gros-q" data-gros-question="${i}" data-gros-text="${escapeAttr(q.text)}" hidden>
<h3 class="gros-question" id="gros-q-${i}">${escapeText(q.text)}</h3>
<div class="gros-options" role="group" aria-labelledby="gros-q-${i}">
${q.options.map((o) => `<button class="gros-option" type="button" aria-pressed="false">${escapeText(o)}</button>`).join('\n')}
</div>
</div>`
  )
  .join('\n')}
<p class="gros-hint">${v('askHint')}</p>
<button class="gros-back" type="button" hidden>${v('askBackLabel')}</button>
</section>`
    : ''
  const layoutOnly = prior ? '' : layout
  return `<div class="gros-root" data-picks="${reveal ? reveal.picks : 0}" data-reward="${escapeAttr(rewardText)}" data-sms="${options.sms ? 'on' : 'off'}" data-show-code="${options.showCode === true ? 'on' : 'off'}" data-mode="${options.mode}" data-step="">
<div class="gros-backdrop" data-gros-close="backdrop"></div>
<div class="gros-dialog${image ? ' gros-has-media' : ''}" role="dialog" aria-modal="true" aria-labelledby="gros-title" tabindex="-1">
<button class="gros-close" type="button" data-gros-close="dismiss" aria-label="Close">${closeIcon}</button>
${image}
<div class="gros-body">
<div class="gros-logo-wrap">${logo}</div>
${game}
${ask}
<section class="gros-step" data-gros-section="signup" hidden>
<h2 class="gros-heading" id="${signupHeadingId}"${!prior && template.boundSlots.includes('heading') ? ' hidden' : ''}>${v(prior ? 'signupHeading' : 'heading')}</h2>
${!prior && template.boundSlots.includes('body') ? '' : `<p class="gros-text">${v(prior ? 'signupBody' : 'body')}</p>`}
${layoutOnly}
${rewardText ? `<p class="gros-reward">${escapeText(rewardText)}</p>` : ''}
<div class="gros-form">
<label class="gros-label" for="gros-email">${v('emailLabel')}</label>
<input class="gros-input" id="gros-email" type="email" autocomplete="email" inputmode="email" maxlength="254" required aria-describedby="gros-email-error">
<p class="gros-field-error" id="gros-email-error" hidden></p>
${smsFields}
<p class="gros-consent">${v('consentText')}${privacy}</p>
<button class="gros-button gros-submit" type="button">${v('submitLabel')}</button>
<p class="gros-form-error" role="alert" hidden></p>
</div>
</section>
<section class="gros-step" data-gros-section="success" hidden>
<h2 class="gros-heading gros-success-heading" tabindex="-1">${v('successHeading')}</h2>
<p class="gros-text">${v('successBody')}</p>
<p class="gros-text gros-already" hidden>This email address is already signed up.</p>
<p class="gros-text gros-confirm" hidden>Please check your inbox and confirm your subscription.</p>
${options.showCode === false ? '' : '<div class="gros-code" hidden><p class="gros-text">Your code</p><p class="gros-code-text"></p></div>'}
</section>
<p class="gros-live" aria-live="polite"></p>
<button class="gros-dismiss" type="button" data-gros-close="dismiss"><span class="gros-dismiss-text">${v('dismissLabel')}</span><span class="gros-done-text">${escapeText(options.doneLabel || 'Close')}</span></button>
</div>
</div>
</div>`
}

/** Font files already checked by parseContent/the brand font reader. */
export function popupFontStyles(faces: FontFace[], prefix = '') {
  return faces
    .map(
      (f) =>
        `@font-face { font-family: "${prefix}${f.family}"; src: url("${f.url}"); font-weight: ${f.weight}; font-style: ${f.italic ? 'italic' : 'normal'}; font-display: swap; }`
    )
    .join('\n')
}

/** The shell's own styles; the template's come after them. */
export function popupStyles(
  template: CompiledTemplate,
  values: SlotValues,
  options: RenderOptions
) {
  const vars = colorSlots.map((s) => `${colorVar(s)}: ${values[s]};`).join(' ')
  const faces = popupFontStyles(options.fontFaces ?? [])
  const body = fontStack(
    values.bodyFont,
    'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
  )
  const heading = fontStack(values.headingFont, body)
  return `${faces}
html, body { margin: 0; padding: 0; background: transparent; }
.gros-root { ${vars} position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; padding: 16px; box-sizing: border-box; font-family: ${body}; color: var(--gp-text); font-size: 16px; line-height: 1.45; }
.gros-root *, .gros-root *::before, .gros-root *::after { box-sizing: border-box; }
.gros-backdrop { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.45); }
.gros-dialog { position: relative; display: flex; width: 100%; max-width: 440px; max-height: calc(100vh - 32px); overflow: auto; background: var(--gp-surface); border-radius: 12px; box-shadow: 0 12px 40px rgba(0, 0, 0, 0.25); outline: none; }
.gros-dialog.gros-has-media { max-width: 760px; }
.gros-media { flex: 0 0 42%; min-height: 100%; }
.gros-image { display: block; width: 100%; height: 100%; object-fit: cover; }
.gros-body { flex: 1; padding: 32px 28px 20px; text-align: center; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); align-content: center; }
.gros-body > .gros-logo-wrap { grid-row: 1; grid-column: 1; }
.gros-body > .gros-step { grid-row: 2; grid-column: 1; align-self: center; min-width: 0; }
.gros-body > .gros-dismiss { grid-row: 3; grid-column: 1; }
/* In a game (where the runtime's fit() keeps it in its box) every step keeps its place, so the popup never changes height between steps. Other templates size to the step shown, so a tall step never makes the others scroll. */
.gros-root.gros-game .gros-body > .gros-step[hidden] { display: block; }
/* A template rule may make a part visible again (a reveal lock): a hidden step stays invisible and never takes a click. */
.gros-body > .gros-step[hidden], .gros-body > .gros-step[hidden] * { visibility: hidden !important; pointer-events: none !important; }
.gros-next[hidden] { display: inline-flex; visibility: hidden; }
.gros-root.gros-fit-clamp :is([data-gros-section="game"], [data-gros-section="ask"], [data-gros-section="signup"]) .gros-text { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; }
.gros-root.gros-fit-text :is([data-gros-section="game"], [data-gros-section="ask"], [data-gros-section="signup"]) .gros-text { display: none; }
.gros-root.gros-fit-tight .gros-body { padding-top: 16px; padding-bottom: 12px; }
.gros-root.gros-fit-tight .gros-logo-wrap { margin-bottom: 6px; }
.gros-root.gros-fit-tight .gros-options { gap: 6px; }
.gros-root.gros-fit-tight .gros-option { min-height: 40px; padding: 8px 14px; }
.gros-root.gros-fit-tight [data-gros-section="ask"] .gros-hint { display: none; }
.gros-close { position: absolute; top: 8px; right: 8px; z-index: 10; display: inline-flex; align-items: center; justify-content: center; width: 44px; height: 44px; border: 0; border-radius: 999px; background: transparent; color: var(--gp-text); cursor: pointer; }
.gros-logo-wrap { margin: 0 0 12px; }
.gros-logo { max-height: 44px; max-width: 160px; object-fit: contain; }
.gros-brand { margin: 0; font-family: ${heading}; font-weight: 700; letter-spacing: 0.02em; }
.gros-heading { margin: 0 0 8px; font-family: ${heading}; font-size: 24px; line-height: 1.2; color: var(--gp-text); outline: none; }
.gros-text, .gros-hint { margin: 0 0 8px; color: var(--gp-muted); }
.gros-hint { font-size: 14px; }
.gros-tpl { margin: 8px 0 16px; }
.gros-button { display: inline-flex; align-items: center; justify-content: center; min-height: 48px; width: 100%; max-width: 320px; margin: 12px auto 0; padding: 12px 24px; border: 0; border-radius: 999px; background: var(--gp-primary); color: var(--gp-on-primary); font: inherit; font-weight: 700; cursor: pointer; }
.gros-button:disabled { cursor: default; opacity: 0.7; }
.gros-button[hidden] { display: none; }
.gros-form { display: flex; flex-direction: column; align-items: stretch; text-align: left; max-width: 320px; margin: 12px auto 0; }
.gros-label { font-size: 14px; font-weight: 600; margin: 8px 0 4px; }
.gros-input { min-height: 48px; padding: 10px 14px; border: 1px solid var(--gp-muted); border-radius: 8px; background: #fff; color: #1c1c1c; font: inherit; }
.gros-input[aria-invalid="true"] { border-color: #b3261e; }
.gros-field-error, .gros-form-error { margin: 4px 0 0; color: #b3261e; font-size: 14px; }
.gros-check { display: flex; gap: 8px; align-items: flex-start; margin: 10px 0 0; font-size: 13px; color: var(--gp-muted); }
.gros-check input { margin-top: 3px; width: 18px; height: 18px; flex: 0 0 auto; }
.gros-consent { margin: 12px 0 0; font-size: 12px; color: var(--gp-muted); }
.gros-privacy { color: inherit; }
.gros-reward { margin: 8px 0 0; font-weight: 700; color: var(--gp-primary); }
.gros-code-text { margin: 4px auto 0; padding: 10px 16px; border: 2px dashed var(--gp-primary); border-radius: 8px; font-size: 22px; font-weight: 800; letter-spacing: 0.08em; user-select: all; display: inline-block; }
.gros-dismiss { margin: 16px auto 0; display: block; min-height: 44px; padding: 8px 16px; border: 0; background: transparent; color: var(--gp-muted); font: inherit; font-size: 14px; text-decoration: underline; cursor: pointer; }
.gros-done-text { display: none; }
.gros-root[data-step="success"] .gros-dismiss { text-decoration: none; }
.gros-root[data-step="success"] .gros-dismiss-text { display: none; }
.gros-root[data-step="success"] .gros-done-text { display: inline; }
.gros-live { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; margin: 0; }
${questionProgressStyles}
.gros-question { margin: 4px 0 10px; font-family: ${heading}; font-size: 19px; line-height: 1.25; color: var(--gp-text); }
.gros-options { display: flex; flex-direction: column; gap: 8px; max-width: 320px; margin: 0 auto; }
.gros-option { display: block; width: 100%; min-height: 48px; padding: 12px 16px; border: 2px solid color-mix(in srgb, var(--gp-primary) 45%, transparent); border-radius: 12px; background: var(--gp-surface); color: var(--gp-text); font: inherit; font-weight: 600; text-align: left; cursor: pointer; }
.gros-option:hover { border-color: var(--gp-primary); }
.gros-option[aria-pressed="true"] { border-color: var(--gp-primary); background: var(--gp-primary); color: var(--gp-on-primary); }
.gros-back { margin: 8px auto 0; display: block; min-height: 44px; padding: 8px 12px; border: 0; background: transparent; color: var(--gp-muted); font: inherit; font-size: 14px; text-decoration: underline; cursor: pointer; }
.gros-back[hidden] { display: none; }
[data-gros-card] { cursor: pointer; border-radius: 8px; }
[data-gros-card]:focus-visible { outline: 3px solid var(--gp-text); outline-offset: 3px; }
.gros-root :focus-visible { outline: 3px solid var(--gp-text); outline-offset: 2px; }
@media (max-width: 600px) {
  .gros-root { align-items: flex-end; padding: 0; }
  .gros-dialog, .gros-dialog.gros-has-media { max-width: none; max-height: 92vh; border-radius: 12px 12px 0 0; flex-direction: column; }
  /* POP-IMG-101: phones keep the picture as a short strip above the words, cropped around its subject. It gets shorter only after the words and spacing were tightened, and goes only if the popup still does not fit. */
  .gros-media { flex: 0 0 auto; height: 132px; max-height: 132px; min-height: 0; overflow: hidden; }
  .gros-body { padding: 28px 16px 16px; }
  .gros-heading { font-size: 21px; }
  .gros-root.gros-fit-media .gros-media { height: 84px; max-height: 84px; }
  .gros-root.gros-fit-nomedia .gros-media { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .gros-root *, .gros-root *::before, .gros-root *::after { transition-duration: 0.01ms !important; transition-delay: 0s !important; animation: none !important; scroll-behavior: auto !important; }
}
${template.css}
${brandDesignStyles(values, options.design)}${
    options.imageWhole
      ? `\n.gros-root .gros-media, .gros-root img[data-gros-image="image"] { background: color-mix(in srgb, var(--gp-primary) 12%, var(--gp-surface)); }\n.gros-root .gros-image, .gros-root img[data-gros-image="image"] { object-fit: contain; object-position: 50% 50%; padding: 12px; }`
      : ''
  }${
    !options.imageWhole && options.imageFocus
      ? `\n.gros-root .gros-image, .gros-root img[data-gros-image="image"] { object-position: ${Math.round(options.imageFocus.x)}% ${Math.round(options.imageFocus.y)}%; }`
      : ''
  }${template.layout === 'split' ? splitStyles(values, heading) + lookStyles(options.look) : ''}`
}

/** The whole frame document. */
export function popupDocument(markup: string, styles: string) {
  const csp = [
    "default-src 'none'",
    'img-src https: data:',
    "style-src 'unsafe-inline'",
    'font-src https: data:',
    `script-src '${runtimeHash}'`,
    "form-action 'none'",
    "base-uri 'none'",
    "connect-src 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "media-src 'none'"
  ].join('; ')
  // `</style` cannot appear in compiled CSS (the compiler refuses it).
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><style>${styles.replace(/<\/style/gi, '')}</style></head><body>${markup}<script>${popupRuntime}</script></body></html>`
}

/** The sandbox every popup frame gets: scripts, never same-origin. */
export const frameSandbox = 'allow-scripts'
