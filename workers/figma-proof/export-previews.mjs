import { readFile, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { inlineAssets } from './inline-assets.mjs'
const directory = resolve(
  process.env.FIGMA_PROOF_STATE_DIR ?? '.audit/figma-proof'
)
const receipt = JSON.parse(
  await readFile(join(directory, 'inline-previews.receipt.json'), 'utf8')
)
const images = inlineAssets(receipt.provider)
if (images.length !== 2) throw new Error('desktop_and_phone_previews_required')
for (let i = 0; i < images.length; i++)
  await writeFile(
    join(
      directory,
      (i === 0 ? 'desktop' : 'phone') + '.' + images[i].extension
    ),
    images[i].bytes,
    { mode: 0o600 }
  )
console.log('Saved desktop and phone inline MCP previews.')
