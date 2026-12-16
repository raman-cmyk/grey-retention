import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { syncBrandArchive } from './archive-workflow.mjs'
const input = JSON.parse(await readFile(process.argv[2], 'utf8'))
console.log(
  JSON.stringify(
    await syncBrandArchive(
      resolve(process.env.FIGMA_PROOF_STATE_DIR ?? '.audit/figma-proof'),
      input
    )
  )
)
