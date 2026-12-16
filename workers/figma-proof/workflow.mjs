import {
  nativeEmailCode,
  emailDesignSchema,
  verifyNativeEvidence
} from '../../features/figma-design/document.ts'
import { resultObject } from './proof-policy.mjs'
import { inlineAssets } from './inline-assets.mjs'

export const phases = [
  'identity',
  'file',
  'session',
  'design',
  'image',
  'phone-image',
  'readback',
  'previews'
]
/** Deterministic, resumable proof. The production campaign system never calls this fixture workflow. */
export async function workflow(
  state,
  sample,
  perform,
  checkpoint,
  savePreviews
) {
  if (
    state.version !== 1 ||
    !Number.isInteger(state.next) ||
    state.next < 0 ||
    state.next > phases.length
  )
    throw new Error('invalid_checkpoint')
  const design = emailDesignSchema.parse({ ...sample, id: state.id })
  while (state.next < phases.length) {
    const phase = phases[state.next]
    let request,
      binding = { ...state }
    const args = { fileKey: state.fileKey, sessionId: state.figmaSessionId }
    if (phase === 'identity') request = { tool: 'whoami', args: {} }
    if (phase === 'file')
      request = {
        tool: 'create_new_file',
        args: {
          planKey: state.planKey,
          editorType: 'design',
          fileName: 'GROS MCP proof — editorial email'
        }
      }
    if (phase === 'session')
      request = {
        tool: 'create_session',
        args: {
          fileKey: state.fileKey,
          description: 'GROS synthetic email proof'
        }
      }
    if (phase === 'design') {
      const code = nativeEmailCode(design)
      binding.code = code
      request = {
        tool: 'use_figma',
        args: {
          ...args,
          code,
          skillNames: 'figma-use,figma-generate-design',
          description: 'Build editable desktop and phone email proofs'
        }
      }
    }
    if (phase === 'image')
      request = {
        tool: 'generate_image',
        args: {
          ...args,
          nodeId: state.photoId,
          width: 600,
          height: 504,
          prompt:
            'Refined editorial interior photograph. A warm sunlit room with an oatmeal linen chair, sheer curtains and a simple wooden side table. Pale plaster walls, tactile natural materials, afternoon shadows. Decorative concept image, not a real branded product. No people, text, logos or watermarks.'
        }
      }
    if (phase === 'phone-image') {
      const code = `const a=await figma.getNodeByIdAsync(${JSON.stringify(state.photoId)});const b=await figma.getNodeByIdAsync(${JSON.stringify(state.frames[1].photoId)});if(!a||!b||!('fills' in a)||!('fills' in b)||!a.fills.some(f=>f.type==='IMAGE'&&f.imageHash))throw new Error('image_missing');b.fills=JSON.parse(JSON.stringify(a.fills));return {mutatedNodeIds:[b.id],imagePresent:true};`
      binding.code = code
      request = {
        tool: 'use_figma',
        args: {
          ...args,
          code,
          skillNames: 'figma-use,figma-generate-design',
          description: 'Reuse included-credit artwork on phone layout'
        }
      }
    }
    if (phase === 'readback') {
      const code = `const out=[];for(const t of ${JSON.stringify(state.frames)}){const f=await figma.getNodeByIdAsync(t.frameId);const p=await figma.getNodeByIdAsync(t.photoId);if(!f||!p||f.type!=='FRAME'||!('fills' in p))throw new Error('node_missing');const texts=f.findAllWithCriteria({types:['TEXT']});out.push({frameId:f.id,width:f.width,textCount:texts.length,imagePresent:p.fills.some(v=>v.type==='IMAGE'&&v.imageHash)});}return {frames:out};`
      binding.code = code
      request = {
        tool: 'use_figma',
        args: {
          ...args,
          code,
          skillNames: 'figma-use',
          description: 'Read persisted nodes from a fresh process'
        }
      }
    }
    if (phase === 'previews') {
      const code = `const a=await figma.getNodeByIdAsync(${JSON.stringify(state.frameId)});const b=await figma.getNodeByIdAsync(${JSON.stringify(state.frames[1].frameId)});if(!a||!b)throw new Error('node_missing');await a.screenshot({scale:1});await b.screenshot({scale:1});return {frameIds:[a.id,b.id]};`
      binding.code = code
      request = {
        tool: 'use_figma',
        args: {
          ...args,
          code,
          skillNames: 'figma-use',
          description: 'Retrieve inline previews through MCP'
        }
      }
    }
    const { provider, execution } = await perform(phase, request, binding)
    if (execution.costUsd !== 0) throw new Error('unexpected_model_usage')
    if (phase === 'previews') {
      const images = inlineAssets(provider)
      if (images.length !== 2) throw new Error('two_previews_required')
      await savePreviews(images)
    } else {
      const data = resultObject(provider)
      if (phase === 'identity') {
        const plans = data.whoami?.plans ?? []
        const selected = state.planKey
          ? plans.find((p) => p.key === state.planKey)
          : plans.length === 1
            ? plans[0]
            : null
        if (!selected || selected.seat !== 'Full' || selected.tier !== 'pro')
          throw new Error('select_professional_full_plan')
        state.planKey = selected.key
      }
      if (phase === 'file') {
        if (
          typeof data.file_key !== 'string' ||
          !/^[A-Za-z0-9_-]{5,128}$/.test(data.file_key)
        )
          throw new Error('invalid_file_evidence')
        state.fileKey = data.file_key
      }
      if (phase === 'session') {
        if (typeof data.sessionId !== 'string')
          throw new Error('session_missing')
        state.figmaSessionId = data.sessionId
      }
      if (phase === 'design') {
        const valid = verifyNativeEvidence(design, data)
        state.frames = valid.frames
        state.frameId = valid.frames[0].frameId
        state.photoId = valid.frames[0].photoId
      }
      if (phase === 'image') {
        if (data.fileKey !== state.fileKey || data.nodeId !== state.photoId)
          throw new Error('wrong_image_evidence')
        state.imageGenerated = true
      }
      if (phase === 'phone-image' && data.imagePresent !== true)
        throw new Error('phone_image_missing')
      if (phase === 'readback') {
        if (
          data.frames?.length !== 2 ||
          data.frames.some(
            (f, i) =>
              f.frameId !== state.frames[i].frameId ||
              f.width !== state.frames[i].width ||
              f.textCount < 10 ||
              !f.imagePresent
          )
        )
          throw new Error('readback_failed')
      }
    }
    state.next++
    await checkpoint(state, phase)
  }
  return {
    passed: true,
    fileKey: state.fileKey,
    frames: state.frames,
    claudeCostUsd: 0
  }
}
