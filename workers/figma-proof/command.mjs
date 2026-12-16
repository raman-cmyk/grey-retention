import { resolve } from 'node:path'
import { invoke } from './run-stage.mjs'
const directory = resolve(
  process.env.FIGMA_PROOF_STATE_DIR ?? '.audit/figma-proof'
)
invoke(directory, process.argv[2] ?? 'tools')
  .then((result) => console.log(JSON.stringify(result)))
  .catch(() => {
    console.error('deterministic_command_failed')
    process.exitCode = 1
  })
