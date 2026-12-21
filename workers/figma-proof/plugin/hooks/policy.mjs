export const proofTools = new Set([
  'search_design_system',
  'whoami',
  'create_session',
  'get_libraries',
  'get_metadata',
  'create_new_file',
  'use_figma',
  'generate_image',
  'get_screenshot',
  'download_assets',
  'upload_assets'
])
export function checkedRequest(request, binding) {
  if (
    !request ||
    !proofTools.has(request.tool) ||
    !request.args ||
    Array.isArray(request.args) ||
    typeof request.args !== 'object'
  )
    throw new Error('request_refused')
  if (request.tool === 'whoami') return request
  if (request.tool === 'create_new_file') {
    if (
      binding.fileKey ||
      request.args.planKey !== binding.planKey ||
      request.args.editorType !== 'design' ||
      !(
        request.args.fileName?.startsWith('GROS MCP proof') ||
        (binding.workspaceTenant &&
          /^[0-9a-f-]{36}$/.test(binding.workspaceTenant) &&
          request.args.fileName === binding.workspaceFileName &&
          binding.workspaceFileName?.startsWith('GROS · '))
      )
    )
      throw new Error('creation_refused')
    return request
  }
  if (!binding.fileKey || request.args.fileKey !== binding.fileKey)
    throw new Error('wrong_proof_file')
  if (
    request.tool === 'upload_assets' &&
    (!Number.isInteger(binding.assetCount) ||
      binding.assetCount < 1 ||
      binding.assetCount > 12 ||
      request.args.count !== binding.assetCount)
  )
    throw new Error('asset_upload_refused')
  if (
    request.tool === 'use_figma' &&
    (!binding.code || request.args.code !== binding.code)
  )
    throw new Error('unapproved_canvas_code')
  if (
    request.tool === 'generate_image' &&
    (!binding.photoId ||
      request.args.nodeId !== binding.photoId ||
      binding.imageGenerated)
  )
    throw new Error('image_request_refused')
  if (
    request.tool === 'get_screenshot' &&
    (!binding.frameId || request.args.nodeId !== binding.frameId)
  )
    throw new Error('wrong_proof_frame')
  return request
}
export function resultObject(result) {
  if (result?.isError) throw new Error('figma_tool_failed')
  if (result?.structuredContent) return result.structuredContent
  for (const block of result?.content ?? [])
    if (block.type === 'text') {
      try {
        return JSON.parse(block.text)
      } catch {
        /* Figma can include explanatory text beside structured evidence. */
      }
    }
  throw new Error('unrecognized_figma_result')
}
export function budgetRemaining(cap, spent) {
  if (
    !Number.isFinite(cap) ||
    !Number.isFinite(spent) ||
    cap < 0 ||
    spent < 0 ||
    spent > cap
  )
    throw new Error('invalid_budget')
  return cap - spent
}
