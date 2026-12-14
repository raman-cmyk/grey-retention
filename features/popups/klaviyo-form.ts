/**
 * POP-001: a brand popup as a Klaviyo sign-up form.
 *
 * The owner asked (7 Dec 2026) that a popup be pushed into the brand's own
 * Klaviyo account and switched live from GROS, so the store needs no
 * install code: Klaviyo's onsite script, already on every Klaviyo store,
 * shows it. This file turns a published popup into the body of Klaviyo's
 * Create Form / Update Form calls (API revision 2026-10-15), with:
 *
 * - the designer's layout as a custom HTML block, byte for byte except for
 *   what Klaviyo forbids there (scripts, styles, inputs, SVG, data-*
 *   attributes), and the designer's CSS as the form's custom CSS, with the
 *   brand's colours set as the CSS variables the compiler put in;
 * - Klaviyo's own blocks for what must work without JavaScript: the email
 *   field, the phone field, the buttons, one radio-button block per
 *   question (stored as a profile property named after the question), the
 *   reward code on the success step;
 * - the display rules as Klaviyo triggers and a teaser.
 *
 * Pure: no network, no database. `warnings` says what Klaviyo cannot do.
 */

import { brandDesignStyles } from './design'
import { colorVar } from './css'
import { removeLegacyQuestionDecoration } from './question-progress'
import { fillSlots, popupFontStyles } from './render'
import { escapeAttr, escapeText } from './escape'
import type { CompiledTemplate } from './compile'
import {
  offerSlotValues,
  popupPresentationCopy,
  sendsCodeByEmail,
  showsSuccessCode,
  type PopupContent
} from './content'
import {
  clampTokens,
  type SiteTokens
} from '@/features/email/design-engine/tokens'
import { brandFontFamily, type ColorSlot } from './slots'

export type FormSource = {
  name: string
  brandName: string
  template: CompiledTemplate
  content: PopupContent
  /** The approved reward, re-derived by the server; never typed by hand. */
  reward: { code: string; label: string } | null
}

export type FormDefinition = {
  name: string
  definition: { versions: Version[] }
  warnings: string[]
}

type Block = Record<string, unknown> & { type: string }
type Step = {
  name: string
  temporary_id: string
  columns: { rows: { blocks: Block[] }[] }[]
}
type Version = Record<string, unknown> & { steps: Step[] }

/** Klaviyo's custom HTML block: what may stay. */
const htmlTags = new Set([
  'div',
  'span',
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'strong',
  'em',
  'b',
  'i',
  'u',
  's',
  'small',
  'sup',
  'sub',
  'br',
  'hr',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'img',
  'picture',
  'figure',
  'figcaption',
  'a',
  'blockquote',
  'section',
  'article',
  'header',
  'footer'
])
const voidTags = new Set(['br', 'hr', 'img'])
const globalAttrs = new Set(['id', 'class', 'dir', 'lang', 'role'])
const tagAttrs: Record<string, Set<string>> = {
  a: new Set(['href']),
  img: new Set(['src', 'alt', 'width', 'height'])
}

/**
 * Keeps the compiled layout inside Klaviyo's custom HTML rules: allowed
 * tags only (anything else is dropped with its children for script-like
 * tags, or unwrapped), allowed attributes only (data-*, tabindex, event
 * handlers and inline styles go), links to https, mailto, tel or a
 * #fragment only.
 */
export function klaviyoHtml(html: string): { html: string; dropped: string[] } {
  const dropped = new Set<string>()
  // Script-like elements go with everything inside them.
  const withoutBlocks = html.replace(
    /<(script|style|svg|math|iframe|object|embed|noscript|button|select|textarea|form)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
    (_, name: string) => {
      dropped.add(name.toLowerCase())
      return ''
    }
  )
  const out = withoutBlocks.replace(
    /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^<>]*?)?)(\/?)>/g,
    (_, close: string, rawName: string, rawAttrs: string, selfClose) => {
      const name = rawName.toLowerCase()
      if (!htmlTags.has(name)) {
        dropped.add(name)
        return ''
      }
      if (close) return `</${name}>`
      const attrs: string[] = []
      for (const m of rawAttrs.matchAll(
        /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g
      )) {
        const key = m[1]!.toLowerCase()
        const raw = m[2] ?? '""'
        const value = raw.replace(/^["']|["']$/g, '')
        const allowed =
          globalAttrs.has(key) ||
          key.startsWith('aria-') ||
          tagAttrs[name]?.has(key)
        if (!allowed) {
          if (!key.startsWith('data-gros') && key !== 'tabindex')
            dropped.add(`${name}[${key}]`)
          continue
        }
        if (key === 'href' || key === 'src') {
          const v = value.trim()
          const ok =
            v.startsWith('#') ||
            /^https:\/\//i.test(v) ||
            (key === 'href' && /^(mailto|tel):/i.test(v))
          if (!ok) {
            dropped.add(`${name}[${key}]`)
            continue
          }
        }
        attrs.push(`${key}="${escapeAttr(value)}"`)
      }
      const a = attrs.length ? ` ${attrs.join(' ')}` : ''
      return voidTags.has(name)
        ? `<${name}${a}>`
        : `<${name}${a}>${selfClose ? `</${name}>` : ''}`
    }
  )
  // The contents of dropped script-like tags must not survive as text.
  const cleaned = out.replace(
    /<\/?(script|style|svg|math|iframe|object|embed|form|input|button|select|textarea|noscript)\b[^>]*>/gi,
    ''
  )
  return { html: cleaned, dropped: [...dropped].sort() }
}

const text = (content: string, classname?: string): Block => ({
  type: 'html_text',
  properties: { content, ...(classname ? { classname } : {}) }
})

const button = (
  label: string,
  action: Record<string, unknown>,
  primary = true,
  design?: SiteTokens
): Block => ({
  type: 'button',
  properties: { label },
  action,
  styles: primary
    ? {
        width: 'fill',
        border_styles: {
          radius: clampTokens(design ?? {})['radius.button'] ?? 999
        }
      }
    : { width: 'fit', background_color: 'rgba(0,0,0,0)' }
})

const step = (name: string, id: string, blocks: Block[]): Step => ({
  name,
  temporary_id: id,
  columns: [{ rows: [{ blocks }] }]
})

/** The brand's colours and fonts as the variables the compiled CSS reads. */
export function brandCss(values: PopupContent['values']) {
  const colors: ColorSlot[] = [
    'primary',
    'onPrimary',
    'surface',
    'text',
    'muted'
  ]
  const vars = colors
    .filter((c) => values[c])
    .map((c) => `${colorVar(c)}:${values[c]}`)
    .join(';')
  const font = values.bodyFont
    ? `font-family:${brandFontFamily(values.bodyFont)};`
    : ''
  return `.gros-popup{${vars};${font}}`
}

/** The whole form body for Create Form (no id) or Update Form (with id). */
export function klaviyoFormDefinition(source: FormSource): FormDefinition {
  const { template, content, brandName } = source
  const v = {
    ...content.values,
    ...offerSlotValues(content.offer),
    ...popupPresentationCopy(content)
  }
  const warnings: string[] = []
  const questions = content.questions.slice(0, 4)
  const layoutHtml =
    questions.length && template.interaction.kind !== 'reveal'
      ? removeLegacyQuestionDecoration(template.html)
      : template.html
  const layout = klaviyoHtml(
    `<div class="gros-root gros-popup"><div class="gros-tpl">${fillSlots(layoutHtml, v)}</div></div>`
  )
  if (layout.dropped.length)
    warnings.push(
      `Klaviyo forms allow no scripts, inputs or SVG, so these parts of the design were left out: ${layout.dropped.join(', ')}.`
    )
  if (template.interaction.kind === 'reveal')
    warnings.push(
      'Klaviyo forms run no JavaScript: the cards show as designed, but the pick-and-reveal animation does not run there.'
    )

  warnings.push(
    'Native Klaviyo fields, buttons and question steps have their own layout. Compare the Klaviyo form with this preview before relying on a visual match.'
  )
  if (content.display.submitDays !== content.display.dismissDays)
    warnings.push(
      'Klaviyo uses one shared close/sign-up cooldown. The separate sign-up cooldown in GROS is applied by the storefront embed only.'
    )
  if (content.fontFaces.length)
    warnings.push(
      'Brand font files are included as custom CSS; confirm that Klaviyo and your store load them correctly.'
    )
  const steps: Step[] = []
  const listId = content.list?.id ?? null
  const list = listId ? { list_id: listId } : {}

  // 1. The design, and the questions, each on its own step.
  const opening: Block[] = [
    text(
      `${template.boundSlots.includes('heading') ? '' : `<h2>${escapeText(v.heading)}</h2>`}${template.boundSlots.includes('body') ? '' : `<p>${escapeText(v.body)}</p>`}`
    ),
    { type: 'custom_html', properties: { content: layout.html } }
  ]
  if (questions.length === 0 && template.interaction.kind !== 'reveal') {
    // A plain sign-up: everything on one step.
    steps.push(
      step('Sign up', 'gros-signup', [
        ...opening,
        ...signupBlocks(source, list)
      ])
    )
  } else {
    steps.push(
      step('Design', 'gros-open', [
        ...opening,
        button(
          v.nextLabel || 'Continue',
          { type: 'next_step', submit: false },
          true,
          content.design
        )
      ])
    )
    questions.forEach((q, i) => {
      const progress = `Question ${i + 1} of ${questions.length}`
      steps.push(
        step(progress, `gros-q${i + 1}`, [
          text(`<p>${progress}</p><h3>${escapeText(q.text)}</h3>`),
          {
            type: 'radio_buttons',
            properties: {
              property_name: q.text,
              label: q.text,
              show_label: false,
              required: true,
              options: q.options.map((o) => ({ label: o, value: o }))
            },
            styles: { arrangement: 'vertical', alignment: 'left' }
          },
          button(
            'Continue',
            { type: 'next_step', submit: false },
            true,
            content.design
          )
        ])
      )
    })
    steps.push(
      step('Sign up', 'gros-signup', [
        text(
          `<h2>${escapeText(v.signupHeading)}</h2><p>${escapeText(v.signupBody)}</p>`
        ),
        ...signupBlocks(source, list)
      ])
    )
  }

  // 3. Success, with the reward.
  const success: Block[] = [
    text(
      `<h2>${escapeText(v.successHeading)}</h2><p>${escapeText(v.successBody)}</p>`
    )
  ]
  if (source.reward && showsSuccessCode(content))
    success.push({
      type: 'coupon',
      properties: {
        coupon: { type: 'static', text: source.reward.code },
        success_message: source.reward.label
      }
    })
  success.push(
    button(
      sendsCodeByEmail(content) ? 'Keep shopping' : v.dismissLabel || 'Close',
      { type: 'close', submit: false },
      false
    )
  )
  steps.push(step('Success', 'gros-success', success))

  // Triggers from the display rules.
  const d = content.display
  const triggers: Record<string, unknown>[] = [
    { type: 'delay', properties: { seconds: d.delaySeconds } },
    {
      type: 'after_close_or_submit_timeout',
      properties: { timeout_days: d.dismissDays }
    }
  ]
  if (d.devices !== 'all')
    triggers.push({ type: 'device', properties: { device: d.devices } })
  if (content.origins.length || d.include.length || d.exclude.length)
    triggers.push({
      type: 'url_patterns',
      properties: {
        allow_list: content.origins.flatMap((origin) =>
          d.include.length
            ? d.include.map((path) => `${origin}${path}`)
            : [`${origin}/*`]
        ),
        ...(d.exclude.length
          ? {
              deny_list: content.origins.flatMap((origin) =>
                d.exclude.map((path) => `${origin}${path}`)
              )
            }
          : {})
      }
    })

  const version: Version = {
    name: source.name,
    type: 'popup',
    channel: 'WEB',
    status: 'draft',
    message_priority: 50,
    properties: {
      accessible_name: `${brandName} sign-up`,
      show_close_button: true,
      rule_based_trigger_evaluation: 'all'
    },
    styles: {
      background_color: v.surface || '#ffffff',
      width: 'medium',
      border_styles: { radius: content.design?.['radius.card'] ?? 12 },
      custom_css: {
        enabled: true,
        css: `${popupFontStyles(content.fontFaces)}\n${brandCss(v)}\n${template.css}
${brandDesignStyles(v, content.design)}`
      }
    },
    triggers,
    ...(d.teaser && v.teaserLabel
      ? {
          teasers: [
            {
              content: `<span style="color:${escapeAttr(v.onPrimary)}">${escapeText(v.teaserLabel)}</span>`,
              location: d.teaserPosition ?? 'bottom_left',
              size: 'small',
              display_order: d.teaserTiming ?? 'after',
              teaser_type: 'rectangle',
              close_button: d.teaserClose ?? false,
              styles: {
                background_color: v.primary,
                corner_radius: d.teaserShape === 'rectangle' ? 4 : 24
              }
            }
          ]
        }
      : {}),
    steps
  }
  return {
    name: `GROS popup · ${source.name}`,
    definition: { versions: [version] },
    warnings
  }
}

function signupBlocks(
  source: FormSource,
  list: Record<string, unknown>
): Block[] {
  const v = source.content.values
  const blocks: Block[] = [
    {
      type: 'email',
      properties: {
        label: v.emailLabel,
        placeholder: v.emailLabel,
        show_label: false,
        required: true
      }
    }
  ]
  if (source.content.sms.enabled) {
    blocks.push({
      type: 'phone_number',
      properties: {
        label: 'Phone number (optional)',
        placeholder: 'Phone number (optional)',
        show_label: false,
        required: false,
        sms_consent_type: ['promotional']
      }
    })
    blocks.push({
      type: 'promotional_sms_checkbox',
      properties: { checkbox_text: escapeText(v.smsConsentText) }
    })
  }
  const privacy = v.privacyUrl
    ? ` <a href="${escapeAttr(v.privacyUrl)}">${escapeText(v.privacyLabel)}</a>`
    : ''
  blocks.push(text(`<p>${escapeText(v.consentText)}${privacy}</p>`))
  blocks.push(
    button(
      v.submitLabel,
      { type: 'next_step', submit: true, properties: list },
      true,
      source.content.design
    )
  )
  return blocks
}

/** Create or Update body for Klaviyo, from a definition. */
export function formCreateBody(form: FormDefinition) {
  return {
    data: {
      type: 'form',
      attributes: {
        name: form.name,
        status: 'draft',
        ab_test: false,
        definition: form.definition
      }
    }
  }
}

export function formUpdateBody(formId: string, form: FormDefinition) {
  return {
    data: {
      type: 'form',
      id: formId,
      attributes: { name: form.name, definition: form.definition }
    }
  }
}

export const formJobBody = (
  kind: 'form-publish-job' | 'form-unpublish-job',
  formId: string
) => ({
  data: {
    type: kind,
    relationships: { form: { data: { type: 'form', id: formId } } }
  }
})
