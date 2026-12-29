// @vitest-environment node
import sharp from 'sharp'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  context: vi.fn(),
  rpc: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn()
}))
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: m.context
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc: m.rpc })
}))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({
    storage: { from: () => ({ upload: m.upload, remove: m.remove }) }
  })
}))
import {
  resetSequenceCard,
  saveSequenceCard,
  setFirstSequenceCards
} from './sequence-card-actions'

const form = (change: Record<string, string | File> = {}) => {
  const f = new FormData()
  for (const [key, value] of Object.entries({
    playbook: 'restock',
    expected: '0',
    name: 'Back in stock',
    theme: 'stone',
    text: 'You go first',
    'front.layout': 'bold',
    'front.headline': 'It is back',
    'front.body': '',
    'front.button': 'Get yours',
    'front.picture': '',
    'back.layout': 'letter',
    'back.headline': 'It is back on Thursday',
    'back.body': 'Hi,\r\n\r\nYou asked.',
    'back.button': '',
    'back.picture': '',
    ...change
  }))
    f.set(key, value)
  return f
}
const photo = async () =>
  new File(
    [
      new Uint8Array(
        await sharp({
          create: { width: 1600, height: 900, channels: 3, background: '#a63' }
        })
          .jpeg()
          .toBuffer()
      )
    ],
    'jar.jpg',
    { type: 'image/jpeg' }
  )

beforeEach(() => {
  vi.resetAllMocks()
  m.context.mockResolvedValue({ kind: 'admin', adminRole: 'super_admin' })
  m.rpc.mockResolvedValue({ data: 1, error: null })
  m.upload.mockResolvedValue({ error: null })
  m.remove.mockResolvedValue({ error: null })
})

describe('editing sequence cards (SEQ-CARDS)', () => {
  it('saves the card a super admin wrote', async () => {
    expect(await saveSequenceCard({}, form())).toEqual({
      message: 'Saved. Every store now sees this Back in stock card.'
    })
    expect(m.rpc).toHaveBeenCalledWith('admin_save_sequence_card', {
      playbook: 'restock',
      expected: 0,
      card: expect.objectContaining({
        name: 'Back in stock',
        hidden: false,
        front: expect.objectContaining({ layout: 'bold', picture: null }),
        back: expect.objectContaining({ body: 'Hi,\n\nYou asked.' })
      })
    })
  })

  it('changes nothing for a plain admin, not even a stored picture', async () => {
    m.context.mockResolvedValue({ kind: 'admin', adminRole: 'admin' })
    const file = await photo()
    const answers = [
      await saveSequenceCard({}, form({ 'front.file': file })),
      await resetSequenceCard({}, form({ expected: '1' }))
    ]
    for (const answer of answers) expect(answer.error).toMatch(/super admin/)
    expect(m.rpc).not.toHaveBeenCalled()
    expect(m.upload).not.toHaveBeenCalled()
  })

  it.each([
    [{ name: ' ' }, 'Write a name.'],
    [{ 'front.headline': '' }, 'Write a headline.'],
    [{ theme: 'pink' }, 'Choose a color.'],
    [{ text: 'x'.repeat(61) }, 'Keep the text message to 60 characters.'],
    [{ playbook: 'nonsense' }, 'Reload the page and try again.']
  ])('refuses %o', async (change, error) => {
    expect(await saveSequenceCard({}, form(change))).toEqual({ error })
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('stores a new picture small and puts it on that email', async () => {
    await saveSequenceCard({}, form({ 'front.file': await photo() }))
    const [path, bytes] = m.upload.mock.calls[0]!
    expect(path).toMatch(/^[0-9a-f-]{36}\.webp$/)
    expect(await sharp(bytes).metadata()).toMatchObject({
      format: 'webp',
      width: 800
    })
    expect(m.rpc.mock.calls[0]![1].card.front.picture).toBe(
      String(path).replace('.webp', '')
    )
  })

  it('refuses a file that is no picture', async () => {
    const file = new File(['<svg onload="x"/>'], 'a.png', { type: 'image/png' })
    expect(
      (await saveSequenceCard({}, form({ 'back.file': file }))).error
    ).toMatch(/could not be read/)
    expect(m.upload).not.toHaveBeenCalled()
  })

  it('says so when someone else saved first, and drops the new picture', async () => {
    m.rpc.mockResolvedValue({
      data: null,
      error: { code: 'PT409', message: 'Sequence card changed' }
    })
    const answer = await saveSequenceCard(
      {},
      form({ 'front.file': await photo() })
    )
    expect(answer.error).toMatch(/changed since you opened it/)
    expect(m.remove).toHaveBeenCalledOnce()
  })

  it('sets four different first cards', async () => {
    const first = (ids: string[]) => {
      const f = new FormData()
      for (const id of ids) f.append('first', id)
      return setFirstSequenceCards({}, f)
    }
    expect(
      (await first(['restock', 'restock', 'bfcm', 'win-back'])).error
    ).toBe('Choose four different cards.')
    expect(m.rpc).not.toHaveBeenCalled()
    const four = ['bfcm', 'restock', 'sale-event', 'win-back']
    expect((await first(four)).message).toMatch(/these four first/)
    expect(m.rpc).toHaveBeenCalledWith('admin_set_first_sequence_cards', {
      playbooks: four
    })
  })
})
