import { compileTemplate } from './compile'

/** The uploaded design, before any workspace branding. No interactive script. */
export function templateReference(
  html: string,
  css: string,
  options: { questions?: boolean } = {}
): string {
  void options
  const { compiled } = compileTemplate({ html, css, reference: true })
  const policy =
    "default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; font-src https: data:; script-src 'none'; form-action 'none'; base-uri 'none'"
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><style>html,body{margin:0;min-height:100%;background:#f3f4f3} .gros-root{min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box;font:16px/1.45 system-ui,sans-serif} .gros-root *{box-sizing:border-box} .gros-tpl{max-width:100%;width:max-content} img{max-width:100%} ${compiled.css.replace(/<\/style/gi, '')}</style></head><body><div class="gros-root"><div class="gros-tpl">${compiled.html}</div></div></body></html>`
}
