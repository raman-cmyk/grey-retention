/**
 * ANGLE-006: what a store says in many of its emails (a slogan, a product
 * block, a sale line) apart from what one email says itself. A slogan under
 * every email is not each one's reason to buy, and the reader takes it for
 * one when it sees them together.
 */

/** This many words in a row, said by other emails too, are a repeat. */
const run = 5
/** A sentence is a repeat when this much of it is: a name in it is not. */
const mostly = 0.7
/** Fewer emails than this never make a repeat: a letter is sent again. */
const fewest = 4

const bare = (word: string) =>
  word.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
const keysOf = (text: string) => text.split(/\s+/).map(bare).filter(Boolean)
const sentence = /(?<=[.!?…])\s+|(?<=[。！？])/u

type Piece = { text: string; keys: string[]; line: number }

/** One letter sent again with a few words changed. */
function sameLetter(a: readonly string[], b: readonly string[]) {
  const most = Math.min(8, Math.max(a.length, b.length) / 10)
  if (Math.abs(a.length - b.length) > most) return false
  const left = new Map<string, number>()
  for (const key of a) left.set(key, (left.get(key) ?? 0) + 1)
  let both = 0
  for (const key of b) {
    const n = left.get(key) ?? 0
    if (n) both++
    left.set(key, n - 1)
  }
  return a.length + b.length - 2 * both <= most
}

/**
 * Splits each email into its own sentences and those it shares with at
 * least four, and a quarter, of the store's different emails. `beside`:
 * other emails of the store, only to compare with, so a new email that is
 * read alone is compared too.
 */
export function splitRepeats(
  texts: readonly string[],
  beside: readonly string[] = []
): { own: string; repeats: string[] }[] {
  const emails = [...texts, ...beside].map((text) => {
    const pieces = text
      .split('\n')
      .flatMap((part, line) =>
        part
          .split(sentence)
          .map((s): Piece => ({ text: s.trim(), keys: keysOf(s), line }))
      )
      .filter((p) => p.text)
    return { pieces, keys: pieces.flatMap((p) => p.keys) }
  })
  const at = (keys: readonly string[], i: number) =>
    keys.slice(i, i + run).join(' ')
  const whole = (piece: Piece) => `= ${piece.keys.join(' ')}`

  const letters: typeof emails = []
  for (const email of emails)
    if (
      email.keys.length &&
      !letters.some((l) => sameLetter(l.keys, email.keys))
    )
      letters.push(email)
  const seen = new Map<string, number>()
  for (const { pieces, keys } of letters)
    for (const said of new Set([
      ...pieces.map(whole),
      ...keys.slice(run - 1).map((_, i) => at(keys, i))
    ]))
      seen.set(said, (seen.get(said) ?? 0) + 1)
  const many = Math.max(fewest, Math.ceil(letters.length / 4))

  return emails.slice(0, texts.length).map(({ pieces, keys }) => {
    const repeated = new Set<number>()
    for (let i = 0; i + run <= keys.length; i++)
      if ((seen.get(at(keys, i)) ?? 0) >= many)
        for (let k = i; k < i + run; k++) repeated.add(k)
    const own: string[] = []
    const repeats: string[] = []
    let start = 0
    let line = -1
    for (const piece of pieces) {
      const end = start + piece.keys.length
      let n = 0
      for (let k = start; k < end; k++) if (repeated.has(k)) n++
      start = end
      if (
        piece.keys.length &&
        ((seen.get(whole(piece)) ?? 0) >= many ||
          n >= piece.keys.length * mostly)
      )
        repeats.push(piece.text)
      else if (piece.line === line) own.push(`${own.pop()} ${piece.text}`)
      else {
        own.push(piece.text)
        line = piece.line
      }
    }
    return { own: own.join('\n'), repeats }
  })
}

/** How much of `line` stands in `text`, 0 to 1: its words two by two. */
export function shareSaid(line: string, text: string) {
  const pairs = (keys: string[]) =>
    keys.length > 1 ? keys.slice(1).map((k, i) => `${keys[i]} ${k}`) : keys
  const said = keysOf(line)
  if (!said.length) return 0
  const there = keysOf(text)
  const has = new Set([...there, ...pairs(there)])
  const asked = pairs(said)
  return asked.filter((p) => has.has(p)).length / asked.length
}
