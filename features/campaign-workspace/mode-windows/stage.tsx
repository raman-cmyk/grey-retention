'use client'

import { Pause, Play, RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { CARD, DAY, MONTH, RING, type Frame } from './motion'
import type { Art, Scene, SceneCard } from './scenes'
import styles from './mode-windows.module.css'

const shapes: Record<Art, string> = {
  mug: 'M17 12h22v5h4a7 7 0 0 1 0 14h-4v5H17zM39 21v6h4a3 3 0 0 0 0-6z',
  bottle: 'M26 4h8v9l5 5v22H21V18l5-5z',
  candle: 'M20 17h20v23H20zM29 5h2v9h-2z',
  bag: 'M19 10l3-5h16l3 5v30H19zM24 18v12h12V18z',
  tote: 'M22 16c0-14 16-14 16 0h5l2 24H15l2-24zM26 16h8c0-8-8-8-8 0z',
  shades: 'M6 16h48v5h-3a10 9 0 0 1-19 0h-4a10 9 0 0 1-19 0H6z',
  jar: 'M18 9h24v7H18zM16 18h28v20H16z',
  plant:
    'M29 24C16 24 14 13 14 8c10 0 16 6 16 12 0-8 6-14 16-14 0 8-4 16-15 18v3h9l-2 13H22l-2-13h9z'
}
const tones = [
  ['#dfe6d3', '#14401f'],
  ['#f3d9bd', '#8a3f1c'],
  ['#e9c9b4', '#7a2f1c'],
  ['#2f5b3a', '#f4e6c8'],
  ['#f6df9d', '#3c4a2a'],
  ['#cfdcec', '#27425f']
] as const

/** A rounded, solid ring: slices of a tube, one behind the other. */
const slices = Array.from({ length: 19 }, (_, i) => {
  const angle = ((i - 9) / 9) * 1.4
  const crest = Math.abs(Math.sin(angle))
  return {
    z: 14.5 * Math.sin(angle),
    width: 29 * Math.cos(angle),
    colour: crest > 0.93 ? '#cdf696' : crest > 0.6 ? '#b9f26c' : '#a0dd55'
  }
})
const tube = RING - 14.5
const point = (angle: number) => {
  const a = (angle * Math.PI) / 180
  return `${(tube * Math.cos(a)).toFixed(2)} ${(tube * Math.sin(a)).toFixed(2)}`
}
/** The open ring of the GROS mark. */
const arc = `M${point(-41)}A${tube} ${tube} 0 1 0 ${point(22)}`

function Ring() {
  return (
    <div className={styles.ring} data-part="ring">
      {slices.map(({ z, width, colour }) => (
        <svg
          key={z}
          viewBox={`${-RING} ${-RING} ${RING * 2} ${RING * 2}`}
          style={{ transform: `translateZ(${z.toFixed(2)}px)` }}
        >
          <path
            d={arc}
            fill="none"
            stroke={colour}
            strokeWidth={width}
            strokeLinecap="round"
          />
        </svg>
      ))}
    </div>
  )
}

function Email({ card }: { card: SceneCard }) {
  const [ground, shape] = tones[card.tone]!
  return (
    <>
      <div className={styles.shadow} data-part="shadow" />
      <div className={styles.email} data-part="email">
        <span className={styles.picture} style={{ background: ground }}>
          <svg viewBox="0 0 60 44">
            <path d={shapes[card.art]} fill={shape} fillRule="evenodd" />
          </svg>
        </span>
        <span className={styles.subject}>{card.title}</span>
        <span className={styles.line} />
        <span className={styles.shop} />
        <span className={styles.pale} data-part="pale" />
        <span className={styles.check} data-part="check">
          <svg viewBox="0 0 24 24">
            <path
              d="M5 12.5l4.5 4.5L19 7.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="3.5"
            />
          </svg>
        </span>
      </div>
    </>
  )
}

const n = (value: number) => value.toFixed(3)

/** Finds the moving parts once and writes only what changed in a frame. */
function painter(root: HTMLElement) {
  const all = (name: string) => [
    ...root.querySelectorAll<HTMLElement>(`[data-part="${name}"]`)
  ]
  const plane = all('plane')[0]!
  const ring = all('ring')[0]!
  const under = all('under')[0]!
  const cursor = all('cursor')[0]!
  const arrow = all('arrow')[0]!
  const [emails, shadows, pales, checks, fills] = [
    all('email'),
    all('shadow'),
    all('pale'),
    all('check'),
    all('fill')
  ] as const
  const last = new WeakMap<HTMLElement, Record<string, string>>()
  const set = (
    el: HTMLElement,
    name: 'transform' | 'opacity' | 'clipPath' | 'visibility',
    value: string
  ) => {
    const seen = last.get(el) ?? {}
    if (seen[name] === value) return
    seen[name] = value
    last.set(el, seen)
    el.style[name] = value
  }
  return ({ camera: c, ring: r, cards, days, cursor: hand }: Frame) => {
    set(
      plane,
      'transform',
      `scale3d(${n(c.zoom)},${n(c.zoom)},${n(c.zoom)}) rotateX(${n(c.tilt)}deg) rotateZ(${n(c.turn)}deg) translate3d(${n(-c.x)}px,${n(-c.y)}px,0)`
    )
    set(
      ring,
      'transform',
      `translate3d(${n(r.x)}px,${n(r.y)}px,0) rotateZ(${n(r.heading)}deg) rotateX(${n(-90 - r.bend * 16 + r.face * (90 - c.tilt))}deg) translateY(${-RING}px) scale3d(${n(1 + r.face * 0.28)},${n(1 + r.face * 0.28)},${n(1 + r.face * 0.28)}) rotateZ(${n(r.roll)}deg)`
    )
    set(
      under,
      'transform',
      `translate3d(${n(r.x)}px,${n(r.y)}px,1px) rotateZ(${n(r.heading)}deg)`
    )
    cards.forEach((card, i) => {
      const hidden = card.out <= 0.001
      const shown = hidden ? 'hidden' : 'visible'
      set(emails[i]!, 'visibility', shown)
      set(shadows[i]!, 'visibility', shown)
      if (hidden) return
      const place = `translate3d(${n(card.x)}px,${n(card.y)}px,`
      set(
        emails[i]!,
        'transform',
        `${place}${n(card.z + 1)}px) rotateX(${n(-card.stand * 70)}deg) translateY(${n((1 - card.out) * CARD.h)}px) rotateZ(${n(card.swing)}deg)`
      )
      set(
        shadows[i]!,
        'transform',
        `${place}1px) skewX(-24deg) scaleY(${n(Math.max(0.001, card.stand * card.out * 0.62))})`
      )
      set(shadows[i]!, 'opacity', n(0.26 - card.z * 0.0018))
      set(pales[i]!, 'opacity', n((1 - card.colour) * 0.8))
      set(checks[i]!, 'opacity', n(card.check))
      set(checks[i]!, 'clipPath', `inset(0 ${n((1 - card.check) * 100)}% 0 0)`)
    })
    days.forEach((day, i) => {
      const rest = n((1 - day.fill) * 100)
      set(fills[i]!, 'visibility', day.fill <= 0 ? 'hidden' : 'visible')
      set(
        fills[i]!,
        'clipPath',
        day.fromLeft
          ? `inset(0 ${rest}% 0 0 round 28px)`
          : `inset(0 0 0 ${rest}% round 28px)`
      )
    })
    set(
      cursor,
      'transform',
      `translate3d(${n(hand.x)}px,${n(hand.y)}px,${n(hand.z)}px) rotateZ(${n(-c.turn)}deg) rotateX(${n(-c.tilt)}deg) scale(${n(0.62 / c.zoom)})`
    )
    set(cursor, 'opacity', n(hand.show))
    set(arrow, 'transform', `translateY(${n(hand.press * 5)}px)`)
  }
}

const still = () =>
  typeof matchMedia === 'function' &&
  matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Plays a scene once. It never loops, can be paused, stops while the tab is
 * hidden, and shows only its last picture when motion is not wanted.
 */
export function Stage({
  scene,
  first,
  onBeat
}: {
  scene: Scene
  /** The number of the first day of the month shown. */
  first: number
  onBeat: (beat: number) => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const clock = useRef(0)
  const [calm] = useState(still)
  const [state, setState] = useState<'playing' | 'paused' | 'done'>('playing')
  const beat = useRef(-1)
  const paint = useRef<((frame: Frame) => void) | null>(null)
  const draw = useCallback(
    (t: number) => {
      if (!root.current) return
      paint.current ??= painter(root.current)
      const frame = scene.frame(t)
      paint.current(frame)
      if (beat.current !== frame.beat) {
        beat.current = frame.beat
        onBeat(frame.beat)
      }
    },
    [scene, onBeat]
  )
  useEffect(() => {
    if (state !== 'playing') return
    if (calm) clock.current = scene.seconds
    draw(clock.current)
    let request = 0
    let before = 0
    const step = (now: number) => {
      // A slow or hidden moment pauses the story; it never jumps ahead.
      const passed = before ? Math.min((now - before) / 1000, 1 / 20) : 0
      before = now
      clock.current = Math.min(scene.seconds, clock.current + passed)
      draw(clock.current)
      if (clock.current >= scene.seconds) setState('done')
      else request = requestAnimationFrame(step)
    }
    request = requestAnimationFrame(step)
    return () => cancelAnimationFrame(request)
  }, [state, scene, draw, calm])
  const label =
    state === 'playing'
      ? 'Pause the animation'
      : state === 'paused'
        ? 'Play the animation'
        : 'Play the animation again'
  const Icon =
    state === 'playing' ? Pause : state === 'paused' ? Play : RotateCcw
  return (
    <>
      <div className={styles.stage} aria-hidden="true" ref={root}>
        <div className={styles.plane} data-part="plane">
          <div
            className={styles.month}
            style={{ width: MONTH.w, height: MONTH.h }}
          >
            {Array.from({ length: MONTH.rows * MONTH.columns }, (_, i) => (
              <span
                key={i}
                className={styles.day}
                style={{
                  left: (i % 7) * DAY.stepX,
                  top: Math.floor(i / 7) * DAY.stepY
                }}
              >
                {first + i}
              </span>
            ))}
          </div>
          {scene.cards.map((card, i) => (
            <span
              key={i}
              className={`${styles.day} ${styles.fill}`}
              data-part="fill"
              style={{
                left: card.column * DAY.stepX,
                top: card.week * DAY.stepY
              }}
            >
              {first + card.week * 7 + card.column}
            </span>
          ))}
          <div className={styles.under} data-part="under" />
          {scene.cards.map((card, i) => (
            <Email key={i} card={card} />
          ))}
          <Ring />
          <div className={styles.cursor} data-part="cursor">
            <span className={styles.arrow} data-part="arrow">
              <svg viewBox="0 0 24 28">
                <path
                  d="M3 2l17 14-8 1.2L7.5 25z"
                  fill="#0f1410"
                  stroke="#fff"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
              </svg>
              <span>You</span>
            </span>
          </div>
        </div>
      </div>
      {calm ? null : (
        <button
          type="button"
          className={styles.play}
          aria-label={label}
          onClick={() => {
            if (state === 'done') clock.current = 0
            setState(state === 'playing' ? 'paused' : 'playing')
          }}
        >
          <Icon size={18} aria-hidden="true" />
        </button>
      )}
    </>
  )
}
