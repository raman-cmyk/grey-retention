// @vitest-environment node
import { it, expect } from 'vitest'
import sharp from 'sharp'
import { clonePathEdgeDistance } from './clone-edge-distance'
const path = 'M0 40 C30 10 70 70 100 40 L100 100 L0 100 Z'
async function render(y = 0, empty = false) {
  return sharp(
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="white"/>' +
        (empty
          ? ''
          : '<g transform="translate(0 ' +
            y +
            ')"><path d="' +
            path +
            '" fill="#367b72"/></g>') +
        '</svg>'
    )
  )
    .png()
    .toBuffer()
}
it('detects displaced and missing required curves from actual rendered pixels', async () => {
  expect(
    await clonePathEdgeDistance({
      render: await render(),
      width: 100,
      height: 100,
      paths: [path]
    })
  ).toBeLessThanOrEqual(1)
  expect(
    await clonePathEdgeDistance({
      render: await render(10),
      width: 100,
      height: 100,
      paths: [path]
    })
  ).toBeGreaterThan(4)
  expect(
    await clonePathEdgeDistance({
      render: await render(0, true),
      width: 100,
      height: 100,
      paths: [path]
    })
  ).toBeGreaterThan(4)
})
