import { readFile, writeFile, unlink, mkdir } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { workflow } from './workflow.mjs'
import { runStage, atomicJson } from './run-stage.mjs'
const dir = resolve(process.env.FIGMA_PROOF_STATE_DIR ?? '.audit/figma-proof'),
  path = join(dir, 'workflow.json')
await mkdir(dir, { recursive: true, mode: 0o700 })
let state
try {
  state = JSON.parse(await readFile(path, 'utf8'))
} catch (error) {
  if (error.code !== 'ENOENT') throw error
  if (!process.argv.includes('--new-proof'))
    throw new Error(
      'Pass --new-proof to explicitly create a new synthetic file and use included image credits.'
    )
  state = { version: 1, id: randomUUID(), next: 0 }
  await atomicJson(path, state)
}
const sample = JSON.parse(
  await readFile(new URL('./sample.json', import.meta.url), 'utf8')
)
const result = await workflow(
  state,
  sample,
  (phase, request, binding) =>
    runStage(dir, 'workflow-' + phase, request, binding),
  async (value, phase) => {
    await atomicJson(path, value)
    await unlink(join(dir, 'workflow-' + phase + '.intent.json'))
  },
  async (images) => {
    for (let i = 0; i < images.length; i++)
      await writeFile(
        join(dir, (i === 0 ? 'desktop' : 'phone') + '.' + images[i].extension),
        images[i].bytes,
        { mode: 0o600 }
      )
  }
)
console.log(JSON.stringify(result))
