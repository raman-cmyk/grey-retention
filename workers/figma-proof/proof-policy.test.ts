// @vitest-environment node
import { describe, it, expect } from 'vitest'
import {
  checkedRequest,
  resultObject,
  budgetRemaining
} from './proof-policy.mjs'
const binding = {
  planKey: 'team::fixture',
  fileKey: 'proof-file',
  frameId: '1:2',
  photoId: '1:3',
  code: 'return 1',
  imageGenerated: false
}
describe('Figma proof operator policy', () => {
  it('never exposes a general MCP or shell proxy', () => {
    for (const tool of [
      'Bash',
      'weave_run_model',
      'generate_figma_design',
      'delete_file'
    ])
      expect(() => checkedRequest({ tool, args: {} }, binding)).toThrow()
  })
  it('accepts only the bound file and pre-approved canvas script', () => {
    expect(
      checkedRequest(
        {
          tool: 'use_figma',
          args: { fileKey: 'proof-file', code: 'return 1' }
        },
        binding
      ).tool
    ).toBe('use_figma')
    expect(() =>
      checkedRequest(
        { tool: 'use_figma', args: { fileKey: 'other', code: 'return 1' } },
        binding
      )
    ).toThrow('wrong_proof_file')
    expect(() =>
      checkedRequest(
        {
          tool: 'use_figma',
          args: { fileKey: 'proof-file', code: 'destructive()' }
        },
        binding
      )
    ).toThrow('unapproved_canvas_code')
  })
  it('prevents a second file creation and wrong-plan creation', () => {
    const request = {
      tool: 'create_new_file',
      args: {
        fileName: 'GROS MCP proof fixture',
        planKey: 'team::fixture',
        editorType: 'design'
      }
    }
    expect(() => checkedRequest(request, binding)).toThrow('creation_refused')
    expect(checkedRequest(request, { planKey: 'team::fixture' }).tool).toBe(
      'create_new_file'
    )
    expect(() => checkedRequest(request, { planKey: 'team::other' })).toThrow()
  })
  it('limits image generation to one dedicated photo node', () => {
    const request = {
      tool: 'generate_image',
      args: { fileKey: 'proof-file', nodeId: '1:3' }
    }
    expect(checkedRequest(request, binding).tool).toBe('generate_image')
    expect(() =>
      checkedRequest(request, { ...binding, imageGenerated: true })
    ).toThrow('image_request_refused')
    expect(() =>
      checkedRequest(
        { ...request, args: { ...request.args, nodeId: '1:2' } },
        binding
      )
    ).toThrow()
  })
  it('binds screenshots to the proof frame', () => {
    expect(() =>
      checkedRequest(
        {
          tool: 'get_screenshot',
          args: { fileKey: 'proof-file', nodeId: '1:9' }
        },
        binding
      )
    ).toThrow('wrong_proof_frame')
  })
  it('requires provider-owned structured evidence', () => {
    expect(
      resultObject({
        content: [{ type: 'text', text: '{"file_key":"proof"}' }]
      })
    ).toEqual({ file_key: 'proof' })
    expect(() => resultObject({ isError: true })).toThrow('figma_tool_failed')
    expect(() =>
      resultObject({
        content: [{ type: 'text', text: 'the model says it worked' }]
      })
    ).toThrow()
  })
  it('treats the paid Figma invoice as exhausting the experiment budget', () => {
    expect(budgetRemaining(20, 20)).toBe(0)
    expect(() => budgetRemaining(20, 21)).toThrow('invalid_budget')
    expect(() => budgetRemaining(20, NaN)).toThrow('invalid_budget')
  })
})

describe('brand workspace scope', () => {
  it('allows only the exact operator-bound brand file name', () => {
    const binding = {
      planKey: 'team::123',
      workspaceTenant: '11111111-1111-4111-8111-111111111111',
      workspaceFileName: 'GROS · Example · Brand workspace'
    }
    const request = {
      tool: 'create_new_file',
      args: {
        planKey: binding.planKey,
        editorType: 'design',
        fileName: binding.workspaceFileName
      }
    }
    expect(checkedRequest(request, binding)).toBe(request)
    expect(() =>
      checkedRequest(
        {
          ...request,
          args: { ...request.args, fileName: 'GROS · Another brand' }
        },
        binding
      )
    ).toThrow('creation_refused')
  })
  it('bounds asset upload URL creation to the bound file and approved count', () => {
    const binding = { fileKey: 'brand-file', assetCount: 2 }
    const request = {
      tool: 'upload_assets',
      args: { fileKey: binding.fileKey, count: 2 }
    }
    expect(checkedRequest(request, binding)).toBe(request)
    expect(() =>
      checkedRequest(
        { ...request, args: { ...request.args, fileKey: 'other-brand' } },
        binding
      )
    ).toThrow('wrong_proof_file')
    expect(() =>
      checkedRequest(
        { ...request, args: { ...request.args, count: 60 } },
        binding
      )
    ).toThrow('asset_upload_refused')
  })
})
