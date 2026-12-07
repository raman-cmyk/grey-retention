import { deflateSync } from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { readPdf } from './pdf'

const bytes = (text: string) => new Uint8Array(Buffer.from(text, 'latin1'))
const objectStream = (inner: string, filter = '/Filter /FlateDecode') => {
  const data = filter
    ? deflateSync(Buffer.from(inner, 'latin1'))
    : Buffer.from(inner, 'latin1')
  return Buffer.concat([
    Buffer.from(
      `5 0 obj\n<< /Type /ObjStm /N 2 /First 10 ${filter} /Length ${data.length} >>\nstream\n`,
      'latin1'
    ),
    data,
    Buffer.from('\nendstream\nendobj\n', 'latin1')
  ])
}

describe('readPdf', () => {
  it('counts the pages of the page tree root', () => {
    expect(
      readPdf(
        bytes(
          '%PDF-1.7\n1 0 obj\n<< /Type /Pages /Kids [2 0 R 3 0 R] /Count 12 >>\nendobj\n2 0 obj\n<< /Type /Pages /Count 5 /Parent 1 0 R >>\nendobj\n%%EOF'
        )
      )
    ).toEqual({ ok: true, pages: 12 })
  })

  it('does not take bookmarks for pages', () => {
    expect(
      readPdf(
        bytes(
          '%PDF-1.7\n1 0 obj\n<< /Type /Outlines /Count 40 >>\nendobj\n2 0 obj\n<< /Resources << /Font << >> >> /Type /Pages /Count 3 >>\nendobj'
        )
      )
    ).toEqual({ ok: true, pages: 3 })
  })

  it('finds the page tree inside a compressed object stream', () => {
    const inner =
      '1 0 2 60 << /Type /Pages /Kids [3 0 R] /Count 18 >> << /Type /Page /Parent 1 0 R >>'
    const file = Buffer.concat([
      Buffer.from('%PDF-1.6\n', 'latin1'),
      objectStream(inner)
    ])
    expect(readPdf(new Uint8Array(file))).toEqual({ ok: true, pages: 18 })
    const plain = Buffer.concat([
      Buffer.from('%PDF-1.6\n', 'latin1'),
      objectStream(inner, '')
    ])
    expect(readPdf(new Uint8Array(plain))).toEqual({ ok: true, pages: 18 })
  })

  it('refuses what is not a PDF, has a password, or has no page count', () => {
    expect(
      readPdf(bytes('<html>%PDF-1.7 /Type /Pages /Count 2</html>'))
    ).toEqual({ ok: false, reason: 'not_pdf' })
    expect(
      readPdf(
        bytes(
          '%PDF-1.7\n<< /Type /Pages /Count 2 >>\ntrailer << /Encrypt 9 0 R >>'
        )
      )
    ).toEqual({
      ok: false,
      reason: 'encrypted'
    })
    expect(readPdf(bytes('%PDF-1.7\n<< /Type /Page >>'))).toEqual({
      ok: false,
      reason: 'no_page_count'
    })
    expect(readPdf(bytes('%PDF-1.7\n/Type /Pages /Count 4'))).toEqual({
      ok: false,
      reason: 'no_page_count'
    })
  })

  it('skips an object stream that is broken or inflates past the limit', () => {
    const broken = Buffer.concat([
      Buffer.from(
        '%PDF-1.6\n5 0 obj\n<< /Type /ObjStm /Filter /FlateDecode >>\nstream\nnot zlib\nendstream',
        'latin1'
      )
    ])
    expect(readPdf(new Uint8Array(broken))).toEqual({
      ok: false,
      reason: 'no_page_count'
    })
    const bomb = Buffer.concat([
      Buffer.from('%PDF-1.6\n', 'latin1'),
      objectStream(' '.repeat(5 * 1024 * 1024) + '<< /Type /Pages /Count 2 >>')
    ])
    expect(readPdf(new Uint8Array(bomb))).toEqual({
      ok: false,
      reason: 'no_page_count'
    })
  })

  it('reads both places, so a small decoy cannot hide a longer document', () => {
    const file = Buffer.concat([
      Buffer.from('%PDF-1.6\n<< /Type /Pages /Count 1 >>\n', 'latin1'),
      objectStream('1 0 << /Type /Pages /Count 900 >>')
    ])
    expect(readPdf(new Uint8Array(file))).toEqual({ ok: true, pages: 900 })
  })

  it('gives up quickly on a file made to keep it searching', () => {
    const started = Date.now()
    expect(
      readPdf(bytes('%PDF-1.7\n' + '/Type/Pages '.repeat(300_000)))
    ).toEqual({ ok: false, reason: 'no_page_count' })
    expect(Date.now() - started).toBeLessThan(2000)
  })
})
