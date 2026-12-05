import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { originalDisposition, originalFileResponse } from './download'
import {
  failureMessage,
  fileHint,
  fileKind,
  retryable,
  safeFileName
} from './limits'

describe('file names and hints', () => {
  it('detects only supported kinds and gives immediate hints', () => {
    expect(fileKind('Spring.HTM')).toBe('html')
    expect(fileKind('note.txt')).toBe('text')
    expect(fileKind('msg.eml')).toBe('eml')
    for (const name of [
      'a.zip',
      'a.mbox',
      'a.msg',
      'a.png',
      'eml',
      'a.eml.exe'
    ])
      expect(fileKind(name)).toBeNull()
    expect(fileHint({ name: 'a.zip', size: 10 })).toMatch(/not supported/)
    expect(fileHint({ name: 'a.eml', size: 0 })).toMatch(/empty/)
    expect(fileHint({ name: 'a.eml', size: 4 * 1024 * 1024 + 1 })).toMatch(
      /4 MB/
    )
    expect(fileHint({ name: 'a.eml', size: 4 * 1024 * 1024 })).toBeNull()
  })

  it('cleans untrusted names: path, controls, overrides and quotes removed, extension kept', () => {
    expect(safeFileName('C:\\Users\\x\\..\\spring.eml')).toBe('spring.eml')
    expect(safeFileName('../../etc/pass"wd.txt')).toBe('passwd.txt')
    expect(safeFileName('inv\u202Elmth.eml')).toBe('invlmth.eml')
    expect(safeFileName('a\u0000b\r\n.html')).toBe('ab.html')
    const long = safeFileName(`${'x'.repeat(400)}.eml`)
    expect(long).toHaveLength(200)
    expect(long.endsWith('….eml')).toBe(true)
  })

  it('gives actionable messages and retries only temporary failures', () => {
    expect(failureMessage('content_too_large')).toMatch(/Nothing was cut/)
    expect(failureMessage('mbox_unsupported')).toMatch(/one email/)
    expect(retryable('storage_unavailable')).toBe(true)
    expect(retryable('malformed')).toBe(false)
    expect(retryable('actor_inactive')).toBe(false)
  })
})

describe('protected original downloads', () => {
  it('serves exact bytes (BOM, CRLF, non-UTF-8, attachment bytes) as a sandboxed attachment', async () => {
    const bytes = new Uint8Array([
      0xef, 0xbb, 0xbf, 0x48, 0x0d, 0x0a, 0xe9, 0x00, 0xff
    ])
    const response = originalFileResponse({
      bytes,
      fileName: 'Café spring.eml',
      mediaType: 'message/rfc822'
    })
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes)
    expect(response.headers.get('content-type')).toBe('message/rfc822')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(response.headers.get('content-security-policy')).toBe(
      "sandbox; default-src 'none'"
    )
    expect(response.headers.get('content-disposition')).toBe(
      `attachment; filename="Cafe spring.eml"; filename*=UTF-8''Caf%C3%A9%20spring.eml`
    )
  })

  it('never lets a name break the header or change the type', () => {
    const header = originalDisposition('evil";\r\nx: y.html', 'text/html')
    expect(header).not.toMatch(/[\r\n]/)
    expect(header.startsWith('attachment; filename="evilx y.html"')).toBe(true)
    expect(originalDisposition('noext', 'message/rfc822')).toContain(
      'filename="noext.eml"'
    )
  })

  it('shortens names at emoji boundaries and always produces a valid header', async () => {
    // Stored name: 200 units including the extension, the emoji never split.
    const stored = safeFileName(`${'a'.repeat(194)}😀${'x'.repeat(10)}.eml`)
    expect(stored).toBe(`${'a'.repeat(194)}….eml`)
    expect(stored.length).toBeLessThanOrEqual(200)
    expect(safeFileName(`${'a'.repeat(193)}😀${'x'.repeat(10)}.eml`)).toBe(
      `${'a'.repeat(193)}😀….eml`
    )
    // Lone surrogates from a hostile name become a replacement character.
    expect(safeFileName('bad\uD800name.eml')).toBe('bad�name.eml')
    // Download stem crossing the 120-unit cut: no URIError, emoji kept whole or dropped.
    const header = originalDisposition(
      `${'a'.repeat(119)}😀x.eml`,
      'message/rfc822'
    )
    expect(header).toBe(
      `attachment; filename="${'a'.repeat(119)}....eml"; filename*=UTF-8''${'a'.repeat(119)}%E2%80%A6.eml`
    )
    const response = originalFileResponse({
      bytes: new Uint8Array([1, 2, 3]),
      fileName: `${'a'.repeat(117)}😀xx.eml`,
      mediaType: 'message/rfc822'
    })
    // 117 + emoji (2 units) fits before the ellipsis at 120 units, so it is kept whole.
    expect(response.headers.get('content-disposition')).toContain(
      `${'a'.repeat(117)}%F0%9F%98%80%E2%80%A6.eml`
    )
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3])
    )
  })
})
