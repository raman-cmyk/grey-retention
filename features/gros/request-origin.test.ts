import { describe, expect, it } from 'vitest'
import { sameGrosOrigin } from './request-origin'

describe('GROS mutation origins', () => {
  const request = (host: string, origin?: string, protocol = 'https:') => ({
    headers: new Headers({ host, ...(origin ? { origin } : {}) }),
    nextUrl: { protocol }
  })
  it('matches the actual host even when Next normalizes a loopback URL', () => {
    expect(
      sameGrosOrigin(
        request('127.0.0.1:3100', 'http://127.0.0.1:3100', 'http:')
      )
    ).toBe(true)
    expect(
      sameGrosOrigin(request('app.example.com', 'https://app.example.com'))
    ).toBe(true)
  })
  it('rejects other hosts, ports, protocols, missing origins and origin paths', () => {
    for (const origin of [
      undefined,
      'https://evil.example',
      'https://app.example.com:444',
      'http://app.example.com',
      'https://app.example.com/path',
      'null'
    ])
      expect(sameGrosOrigin(request('app.example.com', origin))).toBe(false)
    expect(sameGrosOrigin(request('', 'https://app.example.com'))).toBe(false)
  })
})
