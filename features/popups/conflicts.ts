import { parse } from 'parse5'

export type PopupConflictReport = {
  forms: { id: string; name: string }[]
  providers: string[]
  issues: string[]
  checkedAt: string
  reviewKey: string
  needsReview: boolean
}

// Script/iframe evidence only. A provider tag can serve tracking or embedded
// forms too; its presence never proves that an overlay is currently visible.
const providerHosts: Record<string, string> = {
  'static.klaviyo.com': 'Klaviyo',
  'static-forms.klaviyo.com': 'Klaviyo',
  'cdn.attn.tv': 'Attentive',
  'widget.privy.com': 'Privy',
  'assets.privy.com': 'Privy',
  'loader.wisepops.com': 'Wisepops',
  'sdk.postscript.io': 'Postscript',
  'omnisnippet1.com': 'Omnisend',
  'my.omnisend.com': 'Omnisend',
  'cdn.justuno.com': 'Justuno',
  'load.sumo.com': 'Sumo',
  'load.sumome.com': 'Sumo',
  'cdn.zigpoll.com': 'Zigpoll'
}

export function popupProviders(html: string, pageUrl: string): string[] {
  const found = new Set<string>()
  type Node = {
    tagName?: string
    attrs?: { name: string; value: string }[]
    childNodes?: Node[]
  }
  const walk = (node: Node) => {
    if (node.tagName === 'script' || node.tagName === 'iframe') {
      for (const attr of node.attrs ?? []) {
        if (!['src', 'data-src'].includes(attr.name)) continue
        try {
          const url = new URL(attr.value, pageUrl)
          if (!['https:', 'http:'].includes(url.protocol)) continue
          const provider = providerHosts[url.hostname]
          if (provider) found.add(provider)
          if (
            url.hostname === 'cdn.shopify.com' &&
            url.pathname.endsWith('/txtcart-signup-loader.js')
          )
            found.add('TxtCart')
        } catch {
          // An invalid source is not provider evidence.
        }
      }
    }
    // parse5 keeps inert template contents separately; do not scan them.
    for (const child of node.childNodes ?? []) walk(child)
  }
  walk(parse(html) as Node)
  return [...found].sort()
}
