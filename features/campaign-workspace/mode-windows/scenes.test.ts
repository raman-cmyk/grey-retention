import { describe, expect, it } from 'vitest'
import { autopilotScene, manualScene } from './scenes'
import { road, track } from './motion'

const scenes = { autopilotScene, manualScene }

describe.each(Object.entries(scenes))('%s', (_name, scene) => {
  const step = 1 / 60
  const frames = Array.from(
    { length: Math.ceil(scene.seconds / step) + 1 },
    (_, i) => scene.frame(i * step)
  )
  it('never jumps: every moving part changes a little per frame', () => {
    for (let i = 1; i < frames.length; i++) {
      const a = frames[i - 1]!
      const b = frames[i]!
      expect(Math.abs(b.camera.x - a.camera.x)).toBeLessThan(12)
      expect(Math.abs(b.camera.tilt - a.camera.tilt)).toBeLessThan(0.5)
      expect(Math.hypot(b.ring.x - a.ring.x, b.ring.y - a.ring.y)).toBeLessThan(
        34
      )
      b.cards.forEach((card, n) => {
        const was = a.cards[n]!
        // An email still under the calendar may be put anywhere.
        if (was.out > 0.01)
          expect(Math.hypot(card.x - was.x, card.y - was.y)).toBeLessThan(40)
        expect(Math.abs(card.stand - was.stand)).toBeLessThan(0.1)
      })
    }
  })
  it('ends with every new email out, on a filled day', () => {
    const last = scene.frame(scene.seconds)
    expect(last.cards.every((card) => card.out > 0.99)).toBe(true)
    expect(last.beat).toBe(2)
    last.days.forEach((day, i) =>
      expect(day.fill).toBe(
        scene === autopilotScene && scene.cards[i]!.week === 0 ? 0 : 1
      )
    )
  })
  it('gives each email a day of its own', () => {
    const days = scene.cards.map((card) => `${card.week}-${card.column}`)
    expect(new Set(days).size).toBe(days.length)
  })
})

it('in Autopilot nothing is filled before the owner answers', () => {
  for (let t = 0; t < 3.8; t += 0.1)
    expect(autopilotScene.frame(t).days.every((day) => !day.fill)).toBe(true)
})
it('the ring stops as the upright GROS mark', () => {
  const { ring } = autopilotScene.frame(autopilotScene.seconds)
  expect(Math.abs(ring.roll)).toBeLessThan(0.01)
  expect(ring).toMatchObject({ heading: 0, face: 1 })
})
it('a track keeps between its keys and stops where it is flat', () => {
  const value = track([
    [0, 0],
    [1, 10],
    [2, 10],
    [3, 0]
  ])
  for (let t = 0; t <= 3; t += 0.05) {
    expect(value(t)).toBeGreaterThanOrEqual(0)
    expect(value(t)).toBeLessThanOrEqual(10.001)
  }
  expect(value(1.5)).toBe(10)
})
it('the road joins its weeks without a gap', () => {
  const way = road(3, 0, 500)
  for (let d = 1; d < way.length; d += 1) {
    const a = way.at(d - 1)
    const b = way.at(d)
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1.01)
  }
})
