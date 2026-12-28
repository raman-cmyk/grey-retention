import '@testing-library/jest-dom/vitest'
import { afterAll, vi } from 'vitest'

// next/font only works inside the Next compiler. The one local font is the
// GROS Urbanist (components/gros/font.ts); tests see its variable class.
vi.mock('next/font/local', () => ({
  default: () => ({ variable: 'urbanist-variable', className: 'urbanist' })
}))

// React can leave a task queued when a file's last test ends. If jsdom is taken
// away first, that task fails with "window is not defined" and a run where
// every test passed turns red at random (CI-007). Hooks run in reverse order,
// so this one is last: let the queue empty before jsdom goes. The real
// setImmediate is kept, because a test may leave fake timers on.
const nextTurn = globalThis.setImmediate
afterAll(async () => {
  for (let turn = 0; turn < 5; turn++)
    await new Promise<void>((done) => nextTurn(done))
})
