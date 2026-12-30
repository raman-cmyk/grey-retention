// @vitest-environment node
import sharp from 'sharp'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  context: vi.fn(),
  rpc: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
  bucket: vi.fn(),
  library: vi.fn()
}))
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`)
  }
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: m.context
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc: m.rpc })
}))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({ storage: { from: m.bucket } })
}))
vi.mock('@/features/journey/template-library-read', () => ({
  readTemplateLibrary: m.library
}))
import {
  originalCards,
  templateLibrary,
  type TemplateCard
} from '@/features/journey/template-library'
import {
  moveFlowTemplate,
  resetFlowTemplate,
  saveFlowTemplate
} from './flow-template-actions'

const own = 'own-6f9619ff-8b86-4d01-b42d-00cf4fc964ff'
const cart = originalCards.get('cart')!
const card = (change: Partial<TemplateCard> = {}) =>
  JSON.stringify({ ...cart, name: 'My cart', ...change })
const form = (change: Record<string, string | File> = {}) => {
  const f = new FormData()
  for (const [key, value] of Object.entries({
    key: 'cart',
    expected: '0',
    card: card(),
    ...change
  }))
    f.set(key, value)
  return f
}
const design = async () =>
  new File(
    [
      new Uint8Array(
        await sharp({
          create: { width: 900, height: 2000, channels: 3, background: '#a63' }
        })
          .jpeg()
          .toBuffer()
      )
    ],
    'design.jpg',
    { type: 'image/jpeg' }
  )

beforeEach(() => {
  vi.resetAllMocks()
  m.context.mockResolvedValue({ kind: 'admin', adminRole: 'super_admin' })
  m.rpc.mockResolvedValue({ data: 1, error: null })
  m.upload.mockResolvedValue({ error: null })
  m.remove.mockResolvedValue({ error: null })
  m.bucket.mockReturnValue({ upload: m.upload, remove: m.remove })
  m.library.mockResolvedValue(templateLibrary())
})

describe('editing flow templates (FLOW-TEMPLATES-001)', () => {
  it('saves what a super admin wrote', async () => {
    expect(await saveFlowTemplate({}, form())).toEqual({
      message: 'Saved. Every store now sees this My cart template.'
    })
    expect(m.rpc).toHaveBeenCalledWith('admin_save_flow_template', {
      template: 'cart',
      expected: 0,
      card: { ...cart, name: 'My cart' }
    })
    expect(
      await saveFlowTemplate({}, form({ card: card({ hidden: true }) }))
    ).toEqual({ message: 'Saved. Stores do not see My cart.' })
  })

  it('opens a new template under its own address', async () => {
    await expect(saveFlowTemplate({}, form({ key: own }))).rejects.toThrow(
      `redirect:/admin/flow-templates/${own}`
    )
  })

  it('keeps an uploaded design, and removes it when the save is refused', async () => {
    const f = { 'design.1': await design() }
    await saveFlowTemplate({}, form(f))
    expect(m.bucket).toHaveBeenCalledWith('flow-template-pictures')
    const file = m.upload.mock.calls[0]![0] as string
    const saved = m.rpc.mock.calls[0]![1].card as TemplateCard
    expect(saved.messages[0]).toEqual(cart.messages[0])
    expect(saved.messages[1]!.example).toMatchObject({
      design: file.replace('.webp', '')
    })
    expect(m.remove).not.toHaveBeenCalled()
    m.rpc.mockResolvedValue({ data: null, error: { code: 'PT409' } })
    expect((await saveFlowTemplate({}, form(f))).error).toBeTruthy()
    expect(m.remove).toHaveBeenCalledTimes(1)
  })

  it('changes nothing for a plain admin, not even a stored design', async () => {
    m.context.mockResolvedValue({ kind: 'admin', adminRole: 'admin' })
    const move = form({ way: 'later' })
    for (const answer of [
      await saveFlowTemplate({}, form({ 'design.0': await design() })),
      await resetFlowTemplate({}, form({ expected: '1' })),
      await moveFlowTemplate({}, move)
    ])
      expect(answer.error).toMatch(/super admin/)
    expect(m.rpc).not.toHaveBeenCalled()
    expect(m.upload).not.toHaveBeenCalled()
  })

  it.each([
    [{ card: 'nonsense' }, /Reload the page/],
    [{ key: 'nonsense' }, /Reload the page/],
    // One of GROS's own keeps what starts it.
    [{ card: card({ kind: 'browse' }) }, /Reload the page/],
    [{ card: card({ name: ' ' }) }, /name/],
    [{ card: card({ messages: [] }) }, /./]
  ])('refuses %o', async (change, words) => {
    expect((await saveFlowTemplate({}, form(change))).error).toMatch(words)
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('puts an original back, and deletes an own one', async () => {
    expect(await resetFlowTemplate({}, form({ expected: '3' }))).toEqual({
      message: 'The template is back to its original.'
    })
    expect(m.rpc).toHaveBeenCalledWith('admin_reset_flow_template', {
      template: 'cart',
      expected: 3
    })
    await expect(
      resetFlowTemplate({}, form({ key: own, expected: '1' }))
    ).rejects.toThrow('redirect:/admin/flow-templates')
  })

  it('moves a template, and leaves the first one where it is', async () => {
    const first = m.library().then((all: { key: string }[]) => all[0]!.key)
    expect(
      await moveFlowTemplate({}, form({ key: await first, way: 'earlier' }))
    ).toEqual({})
    expect(m.rpc).not.toHaveBeenCalled()
    await moveFlowTemplate({}, form({ key: 'cart', way: 'later' }))
    const { templates } = m.rpc.mock.calls[0]![1]
    expect(templates).toHaveLength(29)
    expect(templates.indexOf('cart')).toBeGreaterThan(
      templates.indexOf('cart-text')
    )
  })
})
