/**
 * AUTO-WIN-001: the maths behind the two mode windows. A scene is a pure
 * function of time, so every frame can be drawn, tested and recorded alone.
 */
export const clamp = (v: number, low = 0, high = 1) =>
  Math.min(high, Math.max(low, v))
export const mix = (a: number, b: number, p: number) => a + (b - a) * p
/** Starts and ends at rest; speed and its change are both smooth. */
export const settle = (p: number) => {
  const x = clamp(p)
  return x * x * x * (x * (x * 6 - 15) + 10)
}
/** Quick to answer, slow to come to rest. */
export const arrive = (p: number) => 1 - Math.pow(1 - clamp(p), 4)
export const during = (t: number, from: number, length: number) =>
  clamp((t - from) / length)

/**
 * A value that goes through its keys without a jump in speed and without
 * passing a key (monotone cubic). Flat keys are true stops.
 */
export function track(keys: readonly (readonly [number, number])[]) {
  const n = keys.length
  const slope = keys
    .slice(1)
    .map(([t, v], i) => (v - keys[i]![1]) / (t - keys[i]![0]))
  const m = keys.map((_, i) => {
    if (i === 0 || i === n - 1) return 0
    const a = slope[i - 1]!
    const b = slope[i]!
    if (a * b <= 0) return 0
    const h0 = keys[i]![0] - keys[i - 1]![0]
    const h1 = keys[i + 1]![0] - keys[i]![0]
    const w1 = 2 * h1 + h0
    const w2 = h1 + 2 * h0
    return (w1 + w2) / (w1 / a + w2 / b)
  })
  return (t: number) => {
    if (t <= keys[0]![0]) return keys[0]![1]
    if (t >= keys[n - 1]![0]) return keys[n - 1]![1]
    let i = 0
    while (t > keys[i + 1]![0]) i++
    const [t0, v0] = keys[i]!
    const [t1, v1] = keys[i + 1]!
    const h = t1 - t0
    const p = (t - t0) / h
    const p2 = p * p
    const p3 = p2 * p
    return (
      v0 * (2 * p3 - 3 * p2 + 1) +
      m[i]! * h * (p3 - 2 * p2 + p) +
      v1 * (3 * p2 - 2 * p3) +
      m[i + 1]! * h * (p3 - p2)
    )
  }
}

/** When a rising track first reaches a value. */
export function timeOf(
  value: (t: number) => number,
  target: number,
  end: number
) {
  let low = 0
  let high = end
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2
    if (value(middle) < target) low = middle
    else high = middle
  }
  return high
}

/** The calendar, in its own units (drawn at twice its size, so it stays sharp). */
export const DAY = { w: 244, h: 204, stepX: 264, stepY: 224 }
export const MONTH = { columns: 7, rows: 4, w: 1828, h: 876 }
export const RING = 92
export const CARD = { w: 150, h: 186 }
export const dayX = (column: number) => column * DAY.stepX + DAY.w / 2
/** Where an email stands on its day. */
export const standY = (row: number) => row * DAY.stepY + 172

export type Pose = { x: number; y: number; heading: number; bend: number }
type Piece = { length: number; at: (d: number) => Pose }

/** The ring's road: along every week, turning round at each end. */
export function road(weeks: number, from: number, stop: number) {
  const left = 70
  const right = MONTH.w - 70
  const radius = DAY.stepY / 2
  const pieces: Piece[] = []
  const starts: number[] = []
  let total = 0
  const add = (piece: Piece) => {
    pieces.push(piece)
    total += piece.length
  }
  for (let week = 0; week < weeks; week++) {
    const y = (week + 1) * DAY.stepY - 10
    const forward = week % 2 === 0
    const x0 = week === 0 ? from : forward ? left : right
    const x1 = week === weeks - 1 ? stop : forward ? right : left
    const way = forward ? 1 : -1
    starts.push(total)
    add({
      length: Math.abs(x1 - x0),
      at: (d) => ({
        x: x0 + way * d,
        y,
        heading: forward ? 0 : 180,
        bend: 0
      })
    })
    if (week === weeks - 1) break
    add({
      length: Math.PI * radius,
      at: (d) => {
        const a = d / radius
        const turn = Math.sin(a)
        return {
          x: x1 + way * radius * turn,
          y: y + radius * (1 - Math.cos(a)),
          heading: forward ? (a * 180) / Math.PI : 180 - (a * 180) / Math.PI,
          bend: way * turn
        }
      }
    })
  }
  return {
    length: total,
    at(d: number): Pose {
      let rest = clamp(d, 0, total)
      for (const piece of pieces) {
        if (rest <= piece.length) return piece.at(rest)
        rest -= piece.length
      }
      const last = pieces[pieces.length - 1]!
      return last.at(last.length)
    },
    /** How far along the road the middle of a day is. */
    distance(week: number, x: number) {
      const x0 = week === 0 ? from : week % 2 === 0 ? left : right
      return starts[week]! + Math.abs(x - x0)
    },
    start: (week: number) => starts[week]!
  }
}

export type Camera = {
  x: number
  y: number
  zoom: number
  tilt: number
  turn: number
}
export type CardFrame = {
  x: number
  y: number
  z: number
  /** 0 lies on the calendar, 1 stands. */
  stand: number
  /** 0 is still under the calendar, 1 is fully out. */
  out: number
  swing: number
  /** 0 is a pale draft, 1 is the finished email. */
  colour: number
  check: number
}
export type Frame = {
  camera: Camera
  /** `face` turns the ring from upright on its road to facing the owner. */
  ring: Pose & { roll: number; face: number }
  cards: CardFrame[]
  /** Per day with an email: how much is filled, and from which side. */
  days: { fill: number; fromLeft: boolean }[]
  cursor: { x: number; y: number; z: number; press: number; show: number }
  beat: number
}
