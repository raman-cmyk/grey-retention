import type { CompiledTemplate } from './compile'
import type { Question } from './content'
import { contrast } from './contrast'
import { escapeAttr, escapeText } from './escape'
import { questionProgressMarkup } from './question-progress'
import type { SlotValues, TextSlot } from './slots'

/**
 * POP-SPLIT-001: the owner's own popup layout (his Barbell Bag popup, 29
 * Dec 2026), for styles whose mapping says `"layout": "split"`.
 *
 * Desktop: a photo fills the left half, one solid colour the right half.
 * Phone: one solid block without a photo, the close button top left. One
 * thing per page: the hook (a game, questions or the offer), the reward,
 * the email, the phone number, the welcome. The email is saved before the
 * phone page opens, so nobody who skips it is lost.
 *
 * Other styles keep GROS's first layout; nothing here touches them.
 */

export type SplitOptions = {
  brandName: string
  /** The offer's own words ("10% off"), or null. */
  reward: string | null
  sms: boolean
  /** Another photo for the phone page; without one the first photo stays. */
  phoneImage: string | null
  questions: Question[]
  showCode: boolean
  doneLabel: string
  /** The code goes out by email: say where to look for it. */
  emailsCode: boolean
  /** POP-FROM-001: the email field is on the first page. */
  emailFirst?: boolean
  /** POP-FROM-001: the style's own drawing is left out (never a game). */
  plain?: boolean
}

/** "10% off" is drawn as "10% OFF", the way the owner writes it. */
export const loud = (label: string) =>
  label.replace(/(\d\s*%\s*)off\b/i, '$1OFF')

/**
 * A headline in two parts: plain words over the part that matters (the
 * offer, or the store's name) in the brand's colour. Words without either
 * are the coloured part themselves.
 */
export function headlineParts(
  text: string,
  accents: readonly (string | null)[]
): { lead: string; accent: string } {
  for (const accent of accents) {
    if (!accent || text.length <= accent.length) continue
    if (text.toLowerCase().endsWith(accent.toLowerCase()))
      return {
        lead: text.slice(0, -accent.length).trim(),
        accent: loud(text.slice(-accent.length))
      }
  }
  return { lead: '', accent: loud(text) }
}

function headline(
  text: string,
  accents: readonly (string | null)[],
  attrs: string
) {
  const { lead, accent } = headlineParts(text, accents)
  const long = accent.length > 34 ? ' gros-long' : ''
  return `<h2 class="gros-title" ${attrs}>${lead ? `<span class="gros-lead">${escapeText(lead)}</span> ` : ''}<span class="gros-accent${long}">${escapeText(accent)}</span></h2>`
}

/** Dial codes for the phone page. A number typed with "+" always wins. */
export const dialCodes = [
  ['US', '+1'],
  ['CA', '+1'],
  ['GB', '+44'],
  ['AU', '+61'],
  ['NZ', '+64'],
  ['IE', '+353'],
  ['DE', '+49'],
  ['FR', '+33'],
  ['NL', '+31'],
  ['SE', '+46'],
  ['NO', '+47'],
  ['DK', '+45'],
  ['ES', '+34'],
  ['IT', '+39'],
  ['CH', '+41'],
  ['AE', '+971'],
  ['SG', '+65'],
  ['IN', '+91'],
  ['NP', '+977'],
  ['ZA', '+27']
] as const

/** "Want?" with an offer reads "Want 10% off?". */
const asked = (heading: string, reward: string) =>
  heading.endsWith('?')
    ? `${heading.slice(0, -1)} ${reward}?`
    : `${heading} ${reward}`

export function splitMarkup(
  template: CompiledTemplate,
  values: SlotValues,
  parts: {
    /** The template's layout with its slots filled. */
    layout: string
    logo: string
    privacy: string
  },
  options: SplitOptions
) {
  const v = (k: TextSlot) => escapeText(values[k])
  const reveal =
    template.interaction.kind === 'reveal' ? template.interaction : null
  const asks = options.questions.length > 0
  const { reward } = options
  const accents = [reward, options.brandName]
  const tpl =
    parts.layout.trim() && (reveal || !options.plain)
      ? `<div class="gros-tpl">${parts.layout}</div>`
      : ''
  const dismiss = `<button class="gros-no" type="button" data-gros-close="dismiss">${v('dismissLabel')}</button>`
  const media = values.image
    ? `<div class="gros-media"><img class="gros-image" src="${escapeAttr(values.image)}" alt="">${
        options.sms && options.phoneImage
          ? `<img class="gros-image gros-image-phone" src="${escapeAttr(options.phoneImage)}" alt="">`
          : ''
      }</div>
<div class="gros-accent-bar" aria-hidden="true"></div>`
    : ''
  const game = reveal
    ? `<section class="gros-step" data-gros-section="game" hidden>
${headline(values.heading, [], 'id="gros-title"')}
<p class="gros-text">${v('body')}</p>
${tpl}
<button class="gros-button gros-next" type="button">${v('nextLabel')}</button>
${dismiss}
</section>
<section class="gros-step" data-gros-section="won" hidden>
${headline(reward ? `You’ve won ${reward}` : 'Nice pick', [reward], 'id="gros-won-title"')}
<p class="gros-text">${reward ? 'It’s yours. Claim it on the next page.' : 'Now tell us where to send the good stuff.'}</p>
${reward ? `<p class="gros-prize${reward.length > 14 ? ' gros-long' : ''}" aria-hidden="true">${escapeText(loud(reward))}</p>` : ''}
<button class="gros-button gros-go" type="button">${reward ? 'Claim it' : 'Continue'}</button>
${dismiss}
</section>`
    : ''
  const ask = asks
    ? `<section class="gros-step" data-gros-section="ask" hidden>
${headline(values.heading, [reward], `id="${reveal ? 'gros-ask-title' : 'gros-title'}"`)}
<p class="gros-text">${v('body')}</p>
${reveal ? '' : tpl}
${options.questions.length > 1 ? questionProgressMarkup(options.questions.length) : ''}
${options.questions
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
<button class="gros-back" type="button" hidden>${v('askBackLabel')}</button>
${reveal ? '' : dismiss}
</section>`
    : ''
  // Neither a game nor questions: the offer itself is the first page.
  // A mystery offer shows its value only once the email is in.
  const shown = template.mystery ? null : reward
  const opening = (words: string) =>
    headline(
      shown && !words.toLowerCase().includes(shown.toLowerCase())
        ? asked(words, shown)
        : words,
      [shown, shown && `${shown}?`],
      'id="gros-title"'
    )
  // The email is on the first page: it gives the offer the hook would.
  const emailFirst = !reveal && !asks && options.emailFirst === true
  const hook =
    !reveal && !asks && !emailFirst
      ? `<section class="gros-step" data-gros-section="hook" hidden>
${opening(values.heading)}
<p class="gros-text">${v('body')}</p>
${tpl}
<button class="gros-button gros-go" type="button">${v('nextLabel')}</button>
${dismiss}
</section>`
      : ''
  const phone = options.sms
    ? `<section class="gros-step" data-gros-section="phone" hidden>
${headline(reward ? `Activate your ${loud(reward)}` : 'Get the news first by text', [], 'id="gros-phone-title"')}
<div class="gros-form">
<div class="gros-input gros-phone-row">
<label class="gros-sr" for="gros-dial">Country code</label>
<select class="gros-dial" id="gros-dial">${dialCodes
        .map(([c, d]) => `<option value="${d}">${c} ${d}</option>`)
        .join('')}</select>
<label class="gros-sr" for="gros-phone">Phone number</label>
<input id="gros-phone" type="tel" autocomplete="tel" inputmode="tel" maxlength="24" placeholder="Phone number" aria-describedby="gros-phone-error gros-sms-words">
</div>
<p class="gros-field-error" id="gros-phone-error" hidden></p>
<button class="gros-button gros-submit-phone" type="button">${reward ? 'Activate discount' : 'Text me'}</button>
<p class="gros-form-error" role="alert" hidden></p>
<p class="gros-consent" id="gros-sms-words">${v('smsConsentText')}${parts.privacy}</p>
</div>
<button class="gros-no gros-skip" type="button">Skip for now</button>
</section>`
    : ''
  const signupWords = `${template.mystery && reward && values.signupHeading.includes(reward) ? headline('Unlock your mystery offer', ['mystery offer'], 'id="gros-signup-title"') : headline(values.signupHeading, accents, 'id="gros-signup-title"')}
<p class="gros-text gros-strong">${template.mystery && reward && values.signupBody.includes('claim your') ? 'Enter your email to open it.' : v('signupBody')}</p>`
  return `${media}
<div class="gros-body">
<div class="gros-logo-wrap">${parts.logo}</div>
${hook}
${game}
${ask}
<section class="gros-step" data-gros-section="signup" hidden>
${
  emailFirst
    ? `${opening(values.signupHeading)}
<p class="gros-text">${v('signupBody')}</p>
${tpl}`
    : signupWords
}
<div class="gros-form">
<label class="gros-sr" for="gros-email">${v('emailLabel')}</label>
<input class="gros-input" id="gros-email" type="email" autocomplete="email" inputmode="email" maxlength="254" required placeholder="${escapeAttr(values.emailLabel)}" aria-describedby="gros-email-error">
<p class="gros-field-error" id="gros-email-error" hidden></p>
<button class="gros-button gros-submit" type="button">${v('submitLabel')}</button>
<p class="gros-form-error" role="alert" hidden></p>
<p class="gros-consent">${v('consentText')}${parts.privacy}</p>
</div>
${emailFirst ? dismiss : ''}
</section>
${phone}
<section class="gros-step" data-gros-section="success" hidden>
${headline(values.successHeading, accents, 'id="gros-done-title" data-gros-done tabindex="-1"')}
<p class="gros-text gros-strong">${v('successBody')}</p>
<p class="gros-text gros-already" hidden>This email address is already signed up.</p>
<p class="gros-text gros-confirm" hidden>Please check your inbox and confirm your subscription.</p>
${options.showCode ? '<div class="gros-code" hidden><p class="gros-text">Your code</p><p class="gros-code-text"></p></div>' : options.emailsCode ? '<p class="gros-text gros-spam">Don’t forget to check your spam or promotions folder.</p>' : ''}
<button class="gros-button" type="button" data-gros-close="done">${escapeText(options.doneLabel)}</button>
</section>
<p class="gros-live" aria-live="polite"></p>
</div>`
}

/** The accent must read on the background; otherwise the text colour is used. */
export function accentColor(values: SlotValues) {
  return contrast(values.primary, values.surface) >= 3
    ? values.primary
    : values.text
}

/** After the shell's styles, the template's and the brand's. */
export function splitStyles(values: SlotValues, heading: string) {
  return `
.gros-split { --gp-accent: ${accentColor(values)}; }
.gros-split .gros-dialog, .gros-split .gros-dialog.gros-has-media { max-width: 560px; min-height: min(500px, calc(100vh - 32px)); border-radius: 10px; }
.gros-split .gros-dialog.gros-has-media { max-width: 1120px; height: min(540px, calc(100vh - 32px)); }
.gros-split .gros-media { position: relative; flex: 0 0 50%; overflow: hidden; }
.gros-split .gros-media .gros-image { position: absolute; inset: 0; border-radius: 0 !important; }
.gros-split .gros-image-phone { opacity: 0; }
.gros-split[data-step="phone"] .gros-image-phone { opacity: 1; }
.gros-split .gros-accent-bar { display: none; flex: 0 0 13px; background: var(--gp-accent); }
.gros-split[data-step="phone"] .gros-accent-bar { display: block; }
.gros-split .gros-body { padding: 32px 32px 24px; }
.gros-split .gros-step { max-width: 440px; width: 100%; margin: 0 auto; }
.gros-split .gros-logo-wrap { margin: 0 0 20px; }
.gros-split .gros-logo { max-height: 46px; max-width: 150px; }
.gros-split .gros-title { margin: 0; font-family: ${heading}; font-weight: 700; text-wrap: balance; color: var(--gp-text); outline: none; }
.gros-split .gros-lead { display: block; font-size: 30px; line-height: 1.2; }
.gros-split .gros-accent { display: block; font-size: 44px; line-height: 1.08; color: var(--gp-accent); }
.gros-split .gros-accent.gros-long { font-size: 32px; }
.gros-split .gros-text { margin: 8px auto 0; max-width: 400px; color: var(--gp-text); text-wrap: balance; }
.gros-split .gros-strong { font-weight: 600; }
.gros-split .gros-spam { font-size: 14px; }
.gros-split .gros-tpl { margin: 20px 0 0; }
.gros-split .gros-button { max-width: 300px; margin: 20px auto 0; font-size: 17px; }
.gros-split .gros-no { display: block; margin: 8px auto 0; min-height: 44px; padding: 8px 16px; border: 0; background: transparent; color: var(--gp-text); font: inherit; font-size: 14px; cursor: pointer; }
.gros-split .gros-form { max-width: 380px; margin-top: 20px; text-align: center; }
.gros-split .gros-input { width: 100%; max-width: 330px; margin: 0 auto; padding: 10px 20px; border: 1px solid color-mix(in srgb, #1c1c1c 45%, #fff); border-radius: 999px; background: #fff; color: #1c1c1c; }
.gros-split .gros-input::placeholder, .gros-split .gros-phone-row input::placeholder { color: #6b6b6b; opacity: 1; }
.gros-split .gros-phone-row { display: flex; align-items: center; gap: 8px; max-width: 380px; padding: 0 20px 0 12px; }
.gros-split .gros-phone-row input { flex: 1; min-width: 0; height: 46px; border: 0; outline: 0; background: transparent; color: #1c1c1c; font: inherit; }
.gros-split .gros-phone-row:focus-within { outline: 3px solid var(--gp-text); outline-offset: 2px; }
.gros-split .gros-dial { height: 44px; border: 0; background: transparent; color: #1c1c1c; font: inherit; font-size: 14px; cursor: pointer; }
.gros-split .gros-form .gros-button { margin-top: 16px; max-width: 290px; }
.gros-split .gros-field-error, .gros-split .gros-form-error { color: ${['#b3261e', '#ffb4ab'].find((red) => contrast(red, values.surface) >= 4.5) ?? 'var(--gp-text)'}; }
.gros-split .gros-consent { margin: 14px 0 0; font-size: 11px; line-height: 1.5; color: var(--gp-text); }
.gros-split [data-gros-section="phone"] .gros-consent { text-align: left; }
.gros-split .gros-prize { display: flex; align-items: center; justify-content: center; margin: 20px auto 0; min-width: 104px; max-width: 200px; min-height: 124px; padding: 14px; border-radius: 12px; background: var(--gp-primary); color: var(--gp-on-primary); font-size: 28px; line-height: 1.1; font-weight: 800; width: min-content; }
.gros-split .gros-prize.gros-long { width: auto; max-width: 240px; min-height: 96px; font-size: 20px; line-height: 1.25; }
.gros-split .gros-code-text { border-color: var(--gp-accent); }
.gros-split .gros-question-progress { margin: 18px auto 12px; }
.gros-split .gros-progress { color: var(--gp-text); text-align: center; }
.gros-split .gros-bar { display: none; }
.gros-split .gros-question { font-size: 18px; margin: 0 0 12px; }
.gros-split .gros-option { min-height: 44px; padding: 9px 16px; border: 1.5px solid var(--gp-accent); border-radius: 999px; background: transparent; text-align: center; }
.gros-split .gros-options { max-width: 300px; }
.gros-split .gros-options:has(> :nth-child(5)) { max-width: 360px; display: grid; grid-template-columns: 1fr 1fr; }
.gros-split[data-look="tiles"] .gros-options, .gros-split[data-look="versus"] .gros-options { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; max-width: 340px; }
.gros-split[data-look="tiles"] .gros-option { min-height: 76px; border-radius: 14px; font-weight: 700; background: color-mix(in srgb, var(--gp-accent) 10%, transparent); }
.gros-split[data-look="versus"] .gros-option { min-height: 150px; border-radius: 16px; font-size: 22px; font-weight: 800; }
.gros-split[data-look="versus"] .gros-option:first-child { background: var(--gp-primary); border-color: var(--gp-primary); color: var(--gp-on-primary); }
.gros-split[data-look="levels"] .gros-options { display: flex; flex-direction: row; align-items: flex-end; justify-content: center; gap: 10px; max-width: 360px; }
.gros-split[data-look="levels"] .gros-option { flex: 1; width: auto; padding: 9px 6px; border-radius: 12px 12px 4px 4px; font-weight: 700; min-height: 70px; background: color-mix(in srgb, var(--gp-accent) 10%, transparent); }
.gros-split[data-look="levels"] .gros-option:nth-child(2) { min-height: 104px; }
.gros-split[data-look="levels"] .gros-option:nth-child(3) { min-height: 138px; }
.gros-split[data-look="levels"] .gros-option:nth-child(4) { min-height: 160px; }
.gros-split[data-look="chips"] .gros-options { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; max-width: 320px; }
.gros-split[data-look="chips"] .gros-option { min-height: 62px; padding: 6px; border-radius: 12px; font-size: 17px; font-weight: 800; }
.gros-split .gros-options:has(> :nth-child(9)) { grid-template-columns: repeat(3, 1fr) !important; gap: 8px; }
.gros-split .gros-options:has(> :nth-child(9)) .gros-option { min-height: 44px; padding: 6px; font-size: 15px; }
.gros-split[data-look="rank"] .gros-option { min-height: 50px; border-radius: 12px; font-weight: 700; }
.gros-split .gros-option[hidden] { display: none; }
.gros-split .gros-option[aria-pressed="true"] { background: var(--gp-primary); border-color: var(--gp-primary); color: var(--gp-on-primary); }
.gros-split[data-play="hold"] [data-gros-card], .gros-split[data-play="scratch"] [data-gros-card] { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; touch-action: none; }
.gros-split .gros-scratch { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 4; border-radius: inherit; cursor: grab; touch-action: none; transition: opacity .35s; }
.gros-split .gros-back { color: var(--gp-text); }
.gros-split .gros-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.gros-split.gros-fit-tight .gros-tpl, .gros-split.gros-fit-tight .gros-form, .gros-split.gros-fit-tight .gros-prize { margin-top: 12px; }
.gros-split.gros-fit-tight .gros-button { margin-top: 12px; }
.gros-split.gros-fit-tight .gros-accent { font-size: 34px; }
.gros-split.gros-fit-tight .gros-lead { font-size: 22px; }
.gros-split.gros-fit-tight .gros-no { margin-top: 0; }
.gros-split[data-look="full"] { padding: 0; }
.gros-split[data-look="full"] .gros-dialog, .gros-split[data-look="full"] .gros-dialog.gros-has-media { width: 100%; max-width: none; height: 100vh; height: 100dvh; max-height: none; border-radius: 0 !important; }
@media (min-width: 601px) and (max-width: 860px) {
  .gros-split .gros-media { flex-basis: 40%; }
  .gros-split .gros-body { padding: 28px 20px 20px; }
  .gros-split .gros-accent { font-size: 34px; }
  .gros-split .gros-lead { font-size: 24px; }
}
@media (min-width: 601px) {
  .gros-split[data-step="phone"] .gros-has-media .gros-logo-wrap { display: none; }
}
@media (max-width: 600px) {
  .gros-split { align-items: center; }
  .gros-split .gros-dialog, .gros-split .gros-dialog.gros-has-media { width: 100%; max-width: none; height: auto; min-height: min(532px, 92vh); max-height: 92vh; border-radius: 0 !important; flex-direction: row; }
  .gros-split[data-look="full"] .gros-dialog, .gros-split[data-look="full"] .gros-dialog.gros-has-media { height: 100vh; height: 100dvh; max-height: none; }
  .gros-split .gros-media, .gros-split .gros-accent-bar, .gros-split[data-step="phone"] .gros-accent-bar { display: none; }
  .gros-split .gros-close { left: 4px; right: auto; }
  .gros-split .gros-body { padding: 40px 20px 20px; }
  .gros-split .gros-logo-wrap { margin-bottom: 16px; }
  .gros-split .gros-logo { max-width: 130px; max-height: 40px; }
  .gros-split .gros-lead { font-size: 22px; }
  .gros-split .gros-accent { font-size: 36px; }
  .gros-split .gros-accent.gros-long { font-size: 27px; }
  .gros-split .gros-text { font-size: 14px; }
  .gros-split .gros-tpl { margin-top: 16px; }
}`
}
