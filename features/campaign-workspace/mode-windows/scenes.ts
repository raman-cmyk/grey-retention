import {
  arrive,
  clamp,
  DAY,
  dayX,
  during,
  mix,
  MONTH,
  RING,
  road,
  settle,
  standY,
  timeOf,
  track,
  type CardFrame,
  type Frame
} from './motion'

export type Art =
  'mug' | 'bottle' | 'candle' | 'bag' | 'tote' | 'shades' | 'jar' | 'plant'
export type SceneCard = {
  week: number
  column: number
  title: string
  art: Art
  tone: number
}
export type Scene = {
  seconds: number
  cards: readonly SceneCard[]
  frame: (t: number) => Frame
}

const circle = 2 * Math.PI * RING
const degrees = (distance: number) => (distance / circle) * 360

/* ------------------------------------------------------------- Autopilot */

/**
 * GROS is the ring. It reads last week's emails, waits while the owner says
 * which drafts are final, and then fills the month by itself.
 */
const past: SceneCard[] = [
  { week: 0, column: 2, title: 'Slow mornings', art: 'mug', tone: 0 },
  { week: 0, column: 4, title: 'Restocked', art: 'bottle', tone: 1 },
  { week: 0, column: 6, title: 'Last call', art: 'candle', tone: 2 }
]
const drafts: SceneCard[] = [
  { week: 1, column: 5, title: 'New roast', art: 'bag', tone: 3 },
  { week: 1, column: 3, title: 'Carry more', art: 'tote', tone: 4 }
]
const made: SceneCard[] = [
  { week: 1, column: 1, title: 'Bright days', art: 'shades', tone: 5 },
  { week: 2, column: 0, title: 'Night care', art: 'jar', tone: 1 },
  { week: 2, column: 2, title: 'Green rooms', art: 'plant', tone: 0 },
  { week: 2, column: 6, title: 'Best sellers', art: 'mug', tone: 2 },
  { week: 3, column: 5, title: 'Soft light', art: 'candle', tone: 4 },
  { week: 3, column: 3, title: 'For you', art: 'bottle', tone: 5 },
  { week: 3, column: 1, title: 'One day only', art: 'bag', tone: 3 }
]
const autopilotCards = [...past, ...drafts, ...made]

const WAIT = 3.15
const GO = 5.35
const END = 11.2
const way = (() => {
  // The road ends where the ring stands as the GROS mark: upright.
  const plain = road(5, -420, MONTH.w / 2)
  const turns = Math.round(plain.length / circle)
  return road(5, -420 + (plain.length - turns * circle), MONTH.w / 2)
})()
const waitAt = way.start(1) + 140
const rest = way.length - waitAt
const travelled = track([
  [0.35, 0],
  [WAIT, waitAt],
  [GO - 0.45, waitAt],
  // An even roll through the month, with a soft start and a long stop.
  [GO + 0.4, waitAt + rest * 0.12],
  [END - 1.7, waitAt + rest * 0.88],
  [END - 0.4, way.length]
])
const cameraX = track([
  [0, 420],
  [1.6, 860],
  [2.8, 1330],
  [3.6, 1250],
  [5.1, 1200],
  [6.7, 880],
  [8.8, 914],
  [END, 914]
])
const cameraY = track([
  [0, 60],
  [1.6, 90],
  [2.9, 190],
  [3.7, 270],
  [5.1, 280],
  [6.7, 380],
  [8.8, 470],
  [END, 560]
])
const zoom = track([
  [0, 0.7],
  [1.4, 0.74],
  [2.8, 0.68],
  [3.7, 0.68],
  [5.1, 0.68],
  [6.9, 0.48],
  [9, 0.38],
  [END, 0.345]
])
const tilt = track([
  [0, 74],
  [1.6, 62],
  [3.2, 58],
  [5.1, 54],
  [9, 46],
  [END, 40]
])
const turn = track([
  [0, -26],
  [2.2, -18],
  [3.8, -12],
  [5.2, -12],
  [7.6, 10],
  [END, 0]
])
const passes = autopilotCards.map((card) =>
  timeOf(travelled, way.distance(card.week, dayX(card.column)), END)
)
/** When the owner says yes to each draft. */
const yes = [3.85, 4.75]
const cursorX = track([
  [3.0, 1960],
  [3.75, dayX(5) + 26],
  [3.95, dayX(5) + 26],
  [4.65, dayX(3) + 26],
  [4.85, dayX(3) + 26],
  [5.6, 640]
])
const cursorY = track([
  [3.0, 760],
  [3.75, standY(1) + 20],
  [4.85, standY(1) + 20],
  [5.6, 900]
])
const press = (t: number, at: number) =>
  t < at ? settle(during(t, at - 0.13, 0.13)) : 1 - settle(during(t, at, 0.22))

export const autopilotScene: Scene = {
  seconds: END,
  cards: autopilotCards,
  frame(t) {
    const distance = travelled(t)
    const pose = way.at(distance)
    const cards = autopilotCards.map((card, i): CardFrame => {
      const at = passes[i]!
      const base = {
        x: dayX(card.column),
        y: standY(card.week),
        z: 1,
        swing: 0
      }
      if (i < past.length)
        // Stands up to be read as the ring comes by, then lies down again.
        return {
          ...base,
          stand:
            settle(during(t, at - 0.42, 0.55)) *
            (1 - settle(during(t, at + 0.75, 0.9))),
          out: 1,
          colour: 1,
          check: 0
        }
      if (i < past.length + drafts.length) {
        const n = i - past.length
        return {
          ...base,
          stand: settle(during(t, 2.75 + n * 0.12, 0.8)),
          out: 1,
          colour: mix(0.45, 1, settle(during(t, yes[n]!, 0.35))),
          check: arrive(during(t, yes[n]!, 0.35))
        }
      }
      return {
        ...base,
        stand: 1,
        out: arrive(during(t, at - 0.1, 0.8)),
        colour: 1,
        check: 0
      }
    })
    return {
      camera: {
        x: cameraX(t),
        y: cameraY(t),
        zoom: zoom(t),
        tilt: tilt(t),
        turn: turn(t)
      },
      ring: {
        ...pose,
        roll: degrees(distance - way.length),
        // It comes to rest facing the owner, as the GROS mark.
        face: settle(during(t, END - 1.7, 1.6))
      },
      cards,
      days: autopilotCards.map((card, i) => {
        if (i < past.length) return { fill: 0, fromLeft: true }
        const n = i - past.length
        if (n < drafts.length)
          return {
            fill: settle(during(t, yes[n]!, 0.45)),
            fromLeft: false
          }
        // Filled by the ring itself, exactly as far as it has rolled.
        const from = way.distance(card.week, dayX(card.column)) - DAY.w / 2
        return {
          fill: clamp((distance - from) / DAY.w),
          fromLeft: card.week % 2 === 0
        }
      }),
      cursor: {
        x: cursorX(t),
        y: cursorY(t),
        z: 96,
        press: Math.max(press(t, yes[0]!), press(t, yes[1]!)),
        show: settle(during(t, 3.05, 0.3)) * (1 - settle(during(t, 5.2, 0.35)))
      },
      beat: t < 2.75 ? 0 : t < GO - 0.3 ? 1 : 2
    }
  }
}

/* ---------------------------------------------------------------- Manual */

/**
 * The same month, the other way round: GROS stands still and offers an
 * email, and the owner carries it to a day and schedules it.
 */
const manualCards: SceneCard[] = [
  { week: 1, column: 1, title: 'Slow mornings', art: 'mug', tone: 0 },
  { week: 2, column: 4, title: 'Carry more', art: 'tote', tone: 4 }
]
const offers = [0.7, 3.95]
const grabs = [1.85, 5.0]
const drops = [3.0, 6.1]
const confirms = [3.45, 6.55]
const MANUAL_END = 7.6
const home = { x: 330, y: 1090 }
const shelf = { x: 560, y: 1120 }
const places = manualCards.map((c) => ({
  x: dayX(c.column),
  y: standY(c.week)
}))
const handX = track([
  [0.9, 1500],
  [1.75, shelf.x + 40],
  [1.95, shelf.x + 40],
  [2.95, places[0]!.x + 40],
  [3.55, places[0]!.x + 40],
  [4.0, places[0]!.x + 120],
  [4.9, shelf.x + 40],
  [5.1, shelf.x + 40],
  [6.05, places[1]!.x + 40],
  [6.65, places[1]!.x + 40],
  [7.4, places[1]!.x + 230]
])
const handY = track([
  [0.9, 1000],
  [1.75, shelf.y - 6],
  [1.95, shelf.y - 6],
  [2.95, places[0]!.y - 6],
  [3.55, places[0]!.y - 6],
  [4.0, places[0]!.y + 90],
  [4.9, shelf.y - 6],
  [5.1, shelf.y - 6],
  [6.05, places[1]!.y - 6],
  [6.65, places[1]!.y - 6],
  [7.4, places[1]!.y + 120]
])

export const manualScene: Scene = {
  seconds: MANUAL_END,
  cards: manualCards,
  frame(t) {
    const cards = manualCards.map((_, i): CardFrame => {
      const place = places[i]!
      const held =
        settle(during(t, grabs[i]!, 0.3)) *
        (1 - settle(during(t, drops[i]! - 0.05, 0.35)))
      const carrying = t >= grabs[i]! && t < drops[i]!
      const x = carrying ? handX(t) - 40 : t < grabs[i]! ? shelf.x : place.x
      const y = carrying ? handY(t) + 6 : t < grabs[i]! ? shelf.y : place.y
      const speed = handX(t + 0.04) - handX(t - 0.04)
      return {
        x,
        y,
        z: 1 + held * 74,
        stand: 1,
        out: arrive(during(t, offers[i]!, 0.75)),
        swing: held * clamp(speed / 9, -9, 9),
        colour: 1,
        check: arrive(during(t, confirms[i]!, 0.35))
      }
    })
    // The ring only turns its head: a short roll on the spot as it offers.
    const nod = offers.reduce(
      (sum, at) => sum + settle(during(t, at - 0.35, 0.8)),
      0
    )
    return {
      camera: {
        x: track([
          [0, 900],
          [2.4, 780],
          [MANUAL_END, 830]
        ])(t),
        y: 640,
        zoom: track([
          [0, 0.39],
          [2.4, 0.44],
          [5, 0.44],
          [MANUAL_END, 0.42]
        ])(t),
        tilt: track([
          [0, 58],
          [2.4, 48],
          [MANUAL_END, 46]
        ])(t),
        turn: track([
          [0, -7],
          [MANUAL_END, 0]
        ])(t)
      },
      ring: { ...home, heading: 0, bend: 0, roll: nod * 360, face: 0.55 },
      cards,
      days: manualCards.map((_, i) => ({
        fill: settle(during(t, confirms[i]!, 0.45)),
        fromLeft: true
      })),
      cursor: {
        x: handX(t),
        y: handY(t),
        z: 96,
        press: Math.max(
          ...grabs.map((g, i) =>
            t >= g && t < drops[i]! ? 1 : press(t, t < g ? g : drops[i]!)
          ),
          ...confirms.map((c) => press(t, c))
        ),
        show: settle(during(t, 0.95, 0.35))
      },
      beat: t < 1.75 ? 0 : t < 3.3 ? 1 : 2
    }
  }
}
