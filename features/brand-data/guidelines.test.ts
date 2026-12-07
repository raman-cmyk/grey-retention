import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { checkGuidelinePdf } from './guideline-check'
import { parseGuidelineId, parseGuidelineUpload } from './guideline-fields'
import {
  guidelineLimits,
  guidelineName,
  guidelinePath,
  pdfRefusal,
  guidelinesReading,
  readingWords
} from './guidelines'

/** BDI-004: the brand guidelines file's checks, before anything is stored. */

const pdf = (pages: number) =>
  new Uint8Array(
    Buffer.from(`%PDF-1.7\n<< /Type /Pages /Count ${pages} >>\n%%EOF`, 'latin1')
  )
const formWith = (file?: File) => {
  const form = new FormData()
  if (file) form.set('file', file)
  return form
}

describe('guideline files', () => {
  it('keeps the bytes under the workspace, as the command decides', () => {
    expect(guidelinePath('t1', 'f1')).toBe('t1/f1.pdf')
  })

  it('cleans the name the list shows', () => {
    expect(guidelineName(' ../Brand\u0000  guide\\v2.pdf ')).toBe(
      '.. Brand guide v2.pdf'
    )
    expect(guidelineName('  ')).toBe('Brand guidelines.pdf')
    const long = guidelineName(`${'a'.repeat(300)}.pdf`)
    expect(long).toHaveLength(200)
    expect(long.endsWith('.pdf')).toBe(true)
  })

  it('reads the picked file, refusing none and one over 4 MB', () => {
    expect(parseGuidelineUpload(formWith())).toEqual({
      error: pdfRefusal('empty')
    })
    expect(parseGuidelineUpload(formWith(new File([], 'a.pdf')))).toEqual({
      error: pdfRefusal('empty')
    })
    const big = new File([new Uint8Array(guidelineLimits.bytes + 1)], 'a.pdf')
    expect(parseGuidelineUpload(formWith(big))).toEqual({
      error: pdfRefusal('too_big')
    })
    const ok = parseGuidelineUpload(
      formWith(new File([pdf(2)], 'My/guide.pdf'))
    )
    expect(ok).toMatchObject({ name: 'My guide.pdf' })
  })

  it('reads the id a Remove names', () => {
    const form = new FormData()
    form.set('id', '11111111-1111-4111-8111-111111111111')
    expect(parseGuidelineId(form)).toBe('11111111-1111-4111-8111-111111111111')
    form.set('id', 'x')
    expect(parseGuidelineId(form)).toBeNull()
  })

  it('checks the bytes: a PDF without a password, of at most 20 pages', () => {
    const ok = checkGuidelinePdf(pdf(20))
    expect(ok).toMatchObject({ pages: 20 })
    expect('sha256' in ok && ok.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(checkGuidelinePdf(pdf(21))).toEqual({
      error: pdfRefusal('too_many_pages', 21)
    })
    expect(pdfRefusal('too_many_pages', 21)).toContain('21 pages')
    expect(checkGuidelinePdf(new Uint8Array())).toEqual({
      error: pdfRefusal('empty')
    })
    expect(checkGuidelinePdf(new Uint8Array(Buffer.from('hello')))).toEqual({
      error: pdfRefusal('not_pdf')
    })
    expect(
      checkGuidelinePdf(new Uint8Array(guidelineLimits.bytes + 1))
    ).toEqual({ error: pdfRefusal('too_big') })
  })
})

describe('where the read of the files stands (BDI-004b)', () => {
  const row = (status: string, checkpoint: unknown = null) => ({
    status,
    updated_at: '2026-12-02T09:00:00Z',
    checkpoint
  })
  it('reads the newest job', () => {
    expect(guidelinesReading(null)).toBeNull()
    for (const status of ['queued', 'retry_wait', 'leased', 'running'])
      expect(guidelinesReading(row(status))).toEqual({ state: 'waiting' })
    expect(
      guidelinesReading(
        row('succeeded', { state: 'ready', findings: 7, files: 2 })
      )
    ).toEqual({
      state: 'read',
      at: '2026-12-02T09:00:00Z',
      findings: 7,
      files: 2
    })
    expect(
      guidelinesReading(
        row('succeeded', { state: 'skipped', reason: 'no_model' })
      )
    ).toEqual({ state: 'not_read', reason: 'no_model' })
    expect(guidelinesReading(row('succeeded', { state: 'none' }))).toBeNull()
    expect(guidelinesReading(row('failed'))).toEqual({
      state: 'not_read',
      reason: 'failed'
    })
  })

  it('says it in the owner’s words', () => {
    expect(
      readingWords(
        { state: 'read', at: '', findings: 1, files: 1 },
        'GROS',
        null
      )
    ).toBe(
      'GROS read your guidelines and learned 1 thing about your voice, customers and products. They go into your Brand book.'
    )
    expect(
      readingWords(
        { state: 'read', at: '', findings: 0, files: 1 },
        'GROS',
        'Dec 2'
      )
    ).toBe(
      'GROS read your guidelines on Dec 2 but found nothing about your voice, customers or products in them.'
    )
    // Fewer files read than uploaded is said, never "read".
    expect(
      readingWords(
        { state: 'read', at: '', findings: 3, files: 1 },
        'GROS',
        'Dec 2',
        2
      )
    ).toBe(
      'GROS read 1 of your 2 files on Dec 2 and learned 3 things. It could not read the rest: remove that file and upload it again to try once more.'
    )
    expect(
      readingWords({ state: 'not_read', reason: 'budget_spent' }, 'GROS', null)
    ).toMatch(/AI budget is used up/)
    expect(
      readingWords({ state: 'not_read', reason: 'failed' }, 'GROS', null)
    ).toBe(
      'GROS could not read your guidelines. Remove the file and upload it again to try once more.'
    )
  })
})
