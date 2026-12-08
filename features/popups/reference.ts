import { compileTemplate } from './compile'
import { buildPopup } from './build'
import { generateContent } from './brand-values'

/** The uploaded design, before any workspace branding. No interactive script. */
export function templateReference(
  html: string,
  css: string,
  options: { questions?: boolean } = {}
): string {
  const { compiled } = compileTemplate({ html, css, reference: true })
  // The bundled styles predate complete popup uploads: their HTML is only
  // the game or question decoration. Show those inside the same neutral
  // signup frame that an admin previews, never a customer's brand.
  if (compiled.interaction.kind === 'reveal' || options.questions) {
    const { content } = generateContent(
      compiled,
      {
        brandName: 'Sample brand',
        domain: null,
        logo: null,
        colors: [],
        fonts: [],
        photos: [],
        codes: [
          {
            id: '00000000-0000-4000-8000-000000000000',
            code: 'SAMPLE10',
            percent: 10
          }
        ],
        maxDiscountPercent: 10,
        lists: []
      },
      { askFirst: options.questions }
    )
    return buildPopup(compiled, content, {
      brandName: 'Sample brand',
      mode: 'preview'
    }).document
  }
  const policy =
    "default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; font-src https: data:; script-src 'none'; form-action 'none'; base-uri 'none'"
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><style>html,body{margin:0;min-height:100%;background:#f3f4f3} .gros-root{min-height:640px;display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box;font:16px/1.45 system-ui,sans-serif} .gros-root *{box-sizing:border-box} .gros-tpl{max-width:100%;width:max-content} img{max-width:100%} ${compiled.css.replace(/<\/style/gi, '')}</style></head><body><div class="gros-root"><div class="gros-tpl">${compiled.html}</div></div></body></html>`
}
