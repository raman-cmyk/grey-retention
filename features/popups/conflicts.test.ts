import { describe, expect, it } from 'vitest'
import { popupProviders } from './conflicts'

describe('popup provider script evidence', () => {
  it('recognizes script and iframe hosts, deferred sources and protocol-relative URLs', () => {
    expect(
      popupProviders(
        '<script src="//cdn.attn.tv/shop/dtag.js"></script><iframe data-src="https://widget.privy.com/widget"></iframe><script src="https://cdn.attn.tv/again"></script>',
        'https://store.com'
      )
    ).toEqual(['Attentive', 'Privy'])
  })
  it('ignores copy, comments, links, inert templates and look-alike hosts', () => {
    expect(
      popupProviders(
        '<p>widget.privy.com</p><!-- <script src="https://widget.privy.com/x"></script> --><a href="https://cdn.attn.tv/x">Link</a><template><script src="https://widget.privy.com/x"></script></template><script src="https://widget.privy.com.evil.com/x"></script><script src="https://widget.privy.com@evil.com/x"></script>',
        'https://store.com'
      )
    ).toEqual([])
  })
  it('does not treat a generic newsletter form as a popup provider', () => {
    expect(
      popupProviders('<form><input type="email"></form>', 'https://store.com')
    ).toEqual([])
  })
  it('recognizes survey and Shopify extension signup scripts without matching arbitrary extension names', () => {
    expect(
      popupProviders(
        '<script src="https://cdn.zigpoll.com/zigpoll-shopify-embed.js"></script><script src="https://cdn.shopify.com/extensions/xyz/assets/txtcart-signup-loader.js"></script><script src="https://cdn.shopify.com/extensions/privy/random.js"></script>',
        'https://store.com'
      )
    ).toEqual(['TxtCart', 'Zigpoll'])
  })
})
