import { describe, expect, it } from 'vitest'
import { shareSaid, splitRepeats } from './repeats'

const slogan = 'One pan. Five jobs done. Nothing else.'
const letters = [
  'A baker wrote to us after a year of loaves and said the crust never sticks.',
  'We pour every pan from a single block of steel in our own small workshop.',
  'Find the seven hidden forks in this picture and tell us where they were.',
  'Your kitchen drawer asked for a word about all the pots that live in it.',
  'Winter soup starts on Sunday evening with onions, butter and some patience.'
]
const words = (n: number, of: string) =>
  Array.from({ length: n }, (_, i) => `${of}${i}`).join(' ')

describe('what a store repeats in its emails (ANGLE-006)', () => {
  it('keeps an email’s own sentences apart from the slogan', () => {
    const split = splitRepeats(letters.map((l) => `${l}\n${slogan}\nShop now`))
    expect(split.map((e) => e.own)).toEqual(letters)
    for (const { repeats } of split)
      expect(repeats).toEqual([
        'One pan.',
        'Five jobs done.',
        'Nothing else.',
        'Shop now'
      ])
  })

  it('also in emails with hardly a word of their own, and in long templates', () => {
    const starts = ['Fall is here.', 'Snow!', 'Rain again.', 'Sun.', 'Wind.']
    for (const shared of ['Shop now', `Shop now\n${words(60, 'lid')}`])
      expect(
        splitRepeats(starts.map((s) => `${s} ${slogan} ${shared}`)).map(
          (e) => e.own
        )
      ).toEqual(starts)
    // Pictures without words of their own: only the subject tells them apart.
    expect(splitRepeats(starts.map(() => slogan)).map((e) => e.own)).toEqual(
      starts.map(() => '')
    )
    const grid = `Our range ${words(480, 'lid')}`
    const long = splitRepeats(
      letters.map((l, i) => `${l} ${words(60, `own${i}x`)}\n${slogan}\n${grid}`)
    )
    long.forEach((e, i) => {
      expect(e.own).toBe(`${letters[i]} ${words(60, `own${i}x`)}`)
      expect(e.repeats.at(-1)).toBe(grid)
    })
  })

  it('moves whole sentences only: a product name stays in its sentence', () => {
    const name = 'North Pan 12 inch carbon steel skillet'
    const own = [
      `The ${name} is poured from one block so the heat spreads evenly.`,
      `Because the ${name} did not exist, a cook in a small town drew it.`,
      `We asked nine bakers what they now make in the ${name} at home.`,
      `Is the ${name} too heavy to lift with one hand after dinner?`,
      `The ${name} never warps.`,
      `Eggs slide off the ${name}.`,
      `Why the ${name} is lighter.`
    ]
    expect(splitRepeats(own)).toEqual(own.map((o) => ({ own: o, repeats: [] })))
  })

  it('compares a new email that is read alone with others of the store', () => {
    const mail = letters.map((l) => `${l} ${slogan}`)
    expect(splitRepeats([mail[0]!])[0]!.repeats).toEqual([])
    expect(splitRepeats([mail[0]!], mail.slice(1))).toEqual([
      {
        own: letters[0],
        repeats: ['One pan.', 'Five jobs done.', 'Nothing else.']
      }
    ])
  })

  it('leaves a letter that goes out three times whole', () => {
    const whole = (texts: string[]) =>
      expect(splitRepeats(texts)).toEqual(
        texts.map((text) => ({ own: text, repeats: [] }))
      )
    whole(Array.from({ length: 3 }, () => letters[0]!))
    whole(
      ['Good morning.', 'A reader asked.', 'It is late.'].map(
        (w) => `${w} ${letters[1]} ${letters[4]}`
      )
    )
    whole(['', 'Soup', letters[0]!])
  })

  it('leaves a line that only a few of many emails say with them', () => {
    const many = Array.from(
      { length: 20 },
      (_, i) => `${words(14, `w${i}x`)}. ${i < 4 ? slogan : ''}`
    )
    expect(splitRepeats(many).every((e) => !e.repeats.length)).toBe(true)
  })

  it('reads past emoji, and sentences without spaces', () => {
    const mixed = splitRepeats(
      letters.map(
        (l, i) => `${l}\nOne pan. ${i % 2 ? '✨ ' : ''}Five jobs done.`
      )
    )
    expect(mixed.every((e) => e.repeats.length === 2)).toBe(true)
    const japanese = ['春です。', '夏です。', '秋です。', '冬です。'].map(
      (s) => `${s}鍋は一つ。仕事は五つ。`
    )
    expect(splitRepeats(japanese)[0]).toEqual({
      own: '春です。',
      repeats: ['鍋は一つ。', '仕事は五つ。']
    })
  })

  it('is quick on the most text one read can hold', () => {
    const start = performance.now()
    splitRepeats(
      Array.from({ length: 20 }, (_, i) => words(600, `a${i % 3}b`)),
      Array.from({ length: 12 }, (_, i) => words(600, `c${i}d`))
    )
    expect(performance.now() - start).toBeLessThan(2_000)
  })

  it('says how much of a line stands in a text', () => {
    expect(shareSaid('one pan — FIVE jobs', slogan)).toBe(1)
    expect(shareSaid('One pan, 5 jobs done, nothing else', slogan)).toBeCloseTo(
      0.67,
      1
    )
    expect(shareSaid('one pan', 'Someone pans for gold')).toBe(0)
    expect(shareSaid(' … ', slogan)).toBe(0)
  })
})
