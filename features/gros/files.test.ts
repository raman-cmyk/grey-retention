// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  parseCsv,
  csvSummary,
  queryCsv,
  prepareAttachment,
  numericCell
} from './files'
const bytes = (text: string) => new TextEncoder().encode(text)
describe('chat file data', () => {
  it('does not mistake decimal commas for thousands or combine different currency units', () => {
    expect(numericCell('19,99')).toBeNull()
    expect(numericCell('$1,200.50')).toBe(1200.5)
    expect(numericCell('(25.50)')).toBe(-25.5)
    expect(csvSummary('amount\n$10\n€20').columns[0]).toMatchObject({
      mixedUnits: true
    })
    expect(csvSummary('amount\n$10\n€20').columns[0]).not.toHaveProperty('sum')
    expect(() =>
      queryCsv('amount\n$10\n€20', {
        measures: [{ label: 'Total', op: 'sum', column: 'amount' }]
      })
    ).toThrow('Mixed currencies')
    expect(csvSummary('phone\n123456\n234567').columns[0]).not.toHaveProperty(
      'min'
    )
  })
  it('parses quoted delimiters, escaped quotes and embedded line breaks without evaluating cells', () => {
    expect(
      parseCsv(
        'product,note\r\n"Tea, mint","He said ""hi""\nagain"\r\n=1+1,safe'
      )
    ).toEqual({
      headers: ['product', 'note'],
      rows: [
        ['Tea, mint', 'He said "hi"\nagain'],
        ['=1+1', 'safe']
      ]
    })
    expect(() => parseCsv('a,a\n1,2')).toThrow('distinct')
    expect(() => parseCsv('a,b\n1')).toThrow('same number')
    expect(() => parseCsv('a\n"unfinished')).toThrow('unfinished')
  })
  it('computes every row instead of just the first preview page', () => {
    const text =
      'channel,revenue\n' +
      Array.from(
        { length: 350 },
        (_, i) => `${i % 2 ? 'sms' : 'email'},${i + 1}`
      ).join('\n')
    expect(csvSummary(text).columns[1]).toMatchObject({
      numericValues: 350,
      sum: 61425,
      min: 1,
      max: 350
    })
    expect(
      queryCsv(text, {
        where: [{ column: 'revenue', op: 'gte', value: 300 }],
        groupBy: ['channel'],
        measures: [{ label: 'Revenue', column: 'revenue', op: 'sum' }]
      })
    ).toMatchObject({
      sourceRows: 350,
      matchedRows: 51,
      totalGroups: 2,
      partial: false,
      rows: [
        ['sms', 8450],
        ['email', 8125]
      ]
    })
  })
  it('uses correct denominators, distinct values and zero-row results', () => {
    const text = 'cohort,amount,id\na,10,u1\na,,u1\na,30,u2\nb,0,u3'
    expect(
      queryCsv(text, {
        where: [{ column: 'cohort', op: 'eq', value: 'a' }],
        measures: [
          { label: 'Average', op: 'mean', column: 'amount' },
          { label: 'Buyers', op: 'distinct', column: 'id' },
          { label: 'Rows', op: 'count', column: null }
        ]
      })
    ).toMatchObject({ matchedRows: 3, rows: [[20, 2, 3]] })
    expect(
      queryCsv(text, {
        where: [{ column: 'cohort', op: 'eq', value: 'missing' }],
        measures: [
          { label: 'Rows', op: 'count', column: null },
          { label: 'Mean', op: 'mean', column: 'amount' }
        ]
      })
    ).toMatchObject({ matchedRows: 0, rows: [[0, null]] })
    expect(() =>
      queryCsv(text, {
        groupBy: ['id'],
        measures: [{ label: 'Rows', op: 'count', column: null }]
      })
    ).toThrow('personal identifiers')
    expect(() =>
      queryCsv(text, {
        groupBy: ['missing'],
        measures: [{ label: 'Rows', op: 'count', column: null }]
      })
    ).toThrow('not in this file')
  })
  it('sniffs real formats and bounds PDF visual inputs', () => {
    expect(
      prepareAttachment(
        'report.pdf',
        bytes('%PDF-1.7\n/Type /Pages /Count 3\n%%EOF')
      )
    ).toMatchObject({ mediaType: 'application/pdf', pages: 3 })
    expect(() =>
      prepareAttachment('report.pdf', bytes('%PDF-1.7\n/Count 21'))
    ).toThrow('20 pages')
    expect(() =>
      prepareAttachment('report.pdf', bytes('%PDF-1.7\n/Count 1 /Encrypt 3'))
    ).toThrow('unencrypted')
    expect(() =>
      prepareAttachment('photo.png', bytes('<html>fake picture</html>'))
    ).toThrow('signature')
    expect(() =>
      prepareAttachment('run.exe', bytes('not executable here'))
    ).toThrow('Use PNG')
    expect(prepareAttachment('rows.csv', bytes('\uFEFFa,b\n1,2')).text).toBe(
      'a,b\n1,2'
    )
    expect(() =>
      prepareAttachment('bad.txt', new Uint8Array([255, 254, 1, 1]))
    ).toThrow('UTF-8')
    expect(() => prepareAttachment('bad.json', bytes('{oops'))).toThrow('JSON')
  })
})
