import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { runBrandDesign } from './brand-workflow.mjs'
if (!process.argv[2]) throw new Error('Private brand packet path required')
const packet = JSON.parse(await readFile(resolve(process.argv[2]), 'utf8'))
const result = await runBrandDesign(
  resolve(process.env.FIGMA_PROOF_STATE_DIR ?? '.audit/figma-proof'),
  packet
)
console.log(
  JSON.stringify({
    passed: result.passed,
    fileKey: result.fileKey,
    pages: result.pages,
    frames: result.campaign.frames,
    claudeCostUsd: result.claudeCostUsd
  })
)
