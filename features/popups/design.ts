import {
  clampTokens,
  type SiteTokens
} from '@/features/email/design-engine/tokens'
import type { SlotValues } from './slots'

/** Known brand rules override surface styling while the template owns layout. */
export function brandDesignStyles(values: SlotValues, raw?: SiteTokens) {
  const design = clampTokens(raw ?? {})
  const rules: string[] = []
  const add = (selectors: string, declarations: string[]) => {
    if (declarations.length)
      rules.push(`${selectors} { ${declarations.join('; ')}; }`)
  }
  const css = (key: keyof SiteTokens, property: string, unit = 'px') =>
    design[key] === undefined
      ? []
      : [`${property}: ${design[key]}${unit} !important`]
  const family = (name: string) =>
    name ? `"${name}", system-ui, sans-serif` : ''
  add(
    '.gros-root, .gros-root .gros-tpl p, .gros-root [data-gros-bound="body"]',
    [
      ...css('type.body', 'font-size'),
      ...css('type.lineHeight', 'line-height', '')
    ]
  )
  add(
    '.gros-root .gros-tpl, .gros-root .gros-tpl *',
    values.bodyFont
      ? [`font-family: ${family(values.bodyFont)} !important`]
      : []
  )
  add(
    '.gros-root .gros-heading, .gros-root .gros-tpl h1, .gros-root .gros-tpl h2, .gros-root [data-gros-bound="heading"]',
    [
      ...(values.headingFont
        ? [`font-family: ${family(values.headingFont)} !important`]
        : []),
      ...css('type.h1', 'font-size'),
      ...css('type.headingCase', 'text-transform', '')
    ]
  )
  add('.gros-root .gros-dialog', css('radius.card', 'border-radius'))
  add(
    '.gros-root .gros-image, .gros-root .gros-tpl img',
    css('radius.image', 'border-radius')
  )
  const buttons =
    '.gros-root .gros-button, .gros-root [data-gros-bound="submitLabel"], .gros-root [data-gros-bound="nextLabel"]'
  add(buttons, [
    ...css('radius.button', 'border-radius'),
    ...css('button.case', 'text-transform', ''),
    ...css('button.weight', 'font-weight', ''),
    ...(design['button.paddingX'] === undefined
      ? []
      : [
          `padding-left: ${design['button.paddingX']}px !important`,
          `padding-right: ${design['button.paddingX']}px !important`
        ]),
    ...(design['button.paddingY'] === undefined
      ? []
      : [
          `padding-top: ${design['button.paddingY']}px !important`,
          `padding-bottom: ${design['button.paddingY']}px !important`
        ]),
    ...(design['button.style'] === undefined
      ? []
      : design['button.style'] === 'outline'
        ? [
            'background: transparent !important',
            'color: var(--gp-primary) !important',
            'border: 2px solid var(--gp-primary) !important'
          ]
        : [
            'background: var(--gp-primary) !important',
            'color: var(--gp-on-primary) !important',
            'border: 2px solid transparent !important'
          ])
  ])
  return rules.join('\n')
}
