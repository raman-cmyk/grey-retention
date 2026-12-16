import { readFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { atomicJson, runStage } from './run-stage.mjs'
import { resultObject } from './proof-policy.mjs'
import { cloneFontInventorySchema } from '../../features/figma-design/clone-font-inventory.ts'
export async function readCloneFonts({
  directory,
  job,
  binding,
  sessionId,
  perform = runStage
}) {
  const fileKey = binding.fileKey ?? binding.file_key,
    path = join(directory, 'clones', job.id, 'font-inventory.json')
  try {
    const saved = JSON.parse(await readFile(path, 'utf8'))
    if (saved.fileKey !== fileKey) throw Error('clone_font_file_changed')
    return cloneFontInventorySchema.parse(saved.fonts)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const d = { tenant: job.tenant_id, families: job.request.workspace.fonts },
    code = `const d=${JSON.stringify(d)};if(figma.root.getSharedPluginData('gros','tenant')!==d.tenant)throw Error('wrong_brand_file');const fonts=(await figma.listAvailableFontsAsync()).map(f=>f.fontName).filter(f=>d.families.includes(f.family));return {fonts,createdNodeIds:[]};`,
    stage = 'clone-fonts-' + job.id
  const result = await perform(
    directory,
    stage,
    {
      tool: 'use_figma',
      args: {
        fileKey,
        sessionId,
        code,
        skillNames: 'figma-use,figma-generate-design',
        description: 'Read available brand font weights and italic styles'
      }
    },
    { fileKey, code }
  )
  if (result.execution.costUsd !== 0) throw Error('unexpected_model_usage')
  const fonts = cloneFontInventorySchema.parse(
    resultObject(result.provider).fonts
  )
  await atomicJson(path, { fileKey, fonts })
  await unlink(join(directory, stage + '.intent.json'))
  return fonts
}
