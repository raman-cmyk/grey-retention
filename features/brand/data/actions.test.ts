import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
const auth = vi.hoisted(() => ({ requireRequestContext: vi.fn() }))
const supabase = vi.hoisted(() => ({ createClient: vi.fn() }))
const env = vi.hoisted(() => ({ values: { AUTH_MODE: 'supabase' } }))
vi.mock('@/features/auth/application/request-context', () => auth)
vi.mock('@/lib/supabase/server', () => supabase)
const storage = vi.hoisted(() => ({
  upload: vi.fn(),
  remove: vi.fn(),
  from: vi.fn(),
  service: vi.fn()
}))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: storage.service
}))
vi.mock('@/lib/env/server', () => ({ getServerEnvironment: () => env.values }))

import { revalidatePath } from 'next/cache'
import {
  markEmailExample,
  removeEmailExample,
  removeGuidelineFile,
  saveDesignPreferences,
  uploadGuidelineFile
} from './actions'
import { pdfRefusal } from './guidelines'

/** BDI-002: "Save example" and "Remove" on the Brand page. */

const tenant = '00000000-0000-4000-8000-000000000101'
const exampleId = '11111111-1111-4111-8111-111111111111'
const form = (values: Record<string, string>) => {
  const data = new FormData()
  for (const [k, v] of Object.entries(values)) data.set(k, v)
  return data
}
let rpc: ReturnType<typeof vi.fn>
const signedInAs = (tenantRole: string) =>
  auth.requireRequestContext.mockResolvedValue({
    tenantId: tenant,
    tenantRole,
    timezone: 'UTC'
  })
const fail = (code: string, hint?: string) =>
  rpc.mockResolvedValueOnce({ data: null, error: { code, message: '', hint } })
beforeEach(() => {
  env.values = { AUTH_MODE: 'supabase' }
  signedInAs('owner')
  rpc = vi.fn(async () => ({ data: 'id', error: null }))
  supabase.createClient.mockResolvedValue({ rpc })
})
afterEach(() => vi.clearAllMocks())

const never = { message: 'MSG1', verdict: 'never', reason: ' Too  loud ' }

describe('markEmailExample', () => {
  it('saves for the session workspace, never one the form names', async () => {
    expect(
      await markEmailExample({}, form({ ...never, t: 'someone-else' }))
    ).toEqual({ message: 'Saved. New emails will not do what you said no to.' })
    expect(rpc).toHaveBeenCalledWith('mark_email_example', {
      t: tenant,
      message_id: 'MSG1',
      verdict: 'never',
      reason: 'Too loud'
    })
    expect(revalidatePath).toHaveBeenCalledWith('/brand')
  })

  it('lets an admin save too, as the command does', async () => {
    signedInAs('admin')
    expect(
      await markEmailExample(
        {},
        form({ message: 'MSG1', verdict: 'like', reason: '' })
      )
    ).toEqual({
      message: 'Saved. New emails will follow what you like about it.'
    })
  })

  it('refuses staff before any call', async () => {
    signedInAs('staff')
    expect(await markEmailExample({}, form(never))).toEqual({
      error: 'Only the owner or an admin can change example emails.'
    })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('refuses the demo sign-in', async () => {
    env.values = { AUTH_MODE: 'demo' }
    expect(await markEmailExample({}, form(never))).toEqual({
      error: 'Please sign in again.'
    })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('answers a plain mistake in words before any call', async () => {
    expect(
      await markEmailExample(
        {},
        form({ message: 'MSG1', verdict: 'never', reason: ' ' })
      )
    ).toEqual({
      error: 'Say in a few words why you never want an email like it.'
    })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('puts each refusal of the database in words', async () => {
    fail('42501')
    expect(await markEmailExample({}, form(never))).toEqual({
      error: 'Only the owner or an admin can change example emails.'
    })
    fail('23514', 'unknown_email')
    expect((await markEmailExample({}, form(never))).error).toMatch(
      /no longer in your Klaviyo history/
    )
    fail('PT409', 'too_many_examples')
    expect((await markEmailExample({}, form(never))).error).toMatch(
      /60 examples, the most we keep/
    )
    fail('XX000')
    expect(await markEmailExample({}, form(never))).toEqual({
      error: 'We could not save the example. Nothing was changed.'
    })
    expect(revalidatePath).not.toHaveBeenCalled()
  })
})

describe('removeEmailExample', () => {
  it('removes by id and refreshes the page', async () => {
    expect(await removeEmailExample({}, form({ id: exampleId }))).toEqual({
      message: 'Removed. New emails will no longer use it.'
    })
    expect(rpc).toHaveBeenCalledWith('remove_email_example', {
      example_id: exampleId
    })
    expect(revalidatePath).toHaveBeenCalledWith('/brand')
  })

  it('refuses staff and a bad id before any call', async () => {
    expect(await removeEmailExample({}, form({ id: 'nope' }))).toEqual({
      error: 'Reload the page and try again.'
    })
    signedInAs('staff')
    expect((await removeEmailExample({}, form({ id: exampleId }))).error).toBe(
      'Only the owner or an admin can change example emails.'
    )
    expect(rpc).not.toHaveBeenCalled()
  })

  it('says an example already gone is gone', async () => {
    fail('42501')
    expect(
      (await removeEmailExample({}, form({ id: exampleId }))).error
    ).toMatch(/already gone/)
  })
})

describe('saveDesignPreferences (BDI-003)', () => {
  const choices = {
    style: 'words',
    photos: 'framed',
    textEmails: 'never',
    revision: '2'
  }

  it('saves for the session workspace and refreshes the page', async () => {
    signedInAs('admin')
    expect(await saveDesignPreferences({}, form(choices))).toEqual({
      message: 'Saved. New plans and emails will follow these choices.'
    })
    expect(rpc).toHaveBeenCalledWith('set_design_preferences', {
      t: tenant,
      expected_revision: 2,
      style: 'words',
      photos: 'framed',
      text_emails: 'never'
    })
    expect(revalidatePath).toHaveBeenCalledWith('/brand')
  })

  it('refuses staff and an altered form before any call', async () => {
    expect(
      (await saveDesignPreferences({}, form({ ...choices, style: 'loud' })))
        .error
    ).toMatch(/Pick one answer/)
    signedInAs('staff')
    expect(await saveDesignPreferences({}, form(choices))).toEqual({
      error: 'Only the owner or an admin can change design preferences.'
    })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('puts a refusal of the database in words', async () => {
    fail('42501')
    expect((await saveDesignPreferences({}, form(choices))).error).toBe(
      'Only the owner or an admin can change design preferences.'
    )
    fail('PT409', 'preferences_changed')
    expect((await saveDesignPreferences({}, form(choices))).error).toMatch(
      /changed these since you opened the page/
    )
    fail('XX000')
    expect((await saveDesignPreferences({}, form(choices))).error).toBe(
      'We could not save your design preferences. Nothing was changed.'
    )
  })
})

describe('guidelines files (BDI-004)', () => {
  const pdf = (pages = 3) =>
    new File([`%PDF-1.7\n<< /Type /Pages /Count ${pages} >>`], 'My guide.pdf')
  const upload = (file: File = pdf()) => {
    const data = new FormData()
    data.set('file', file)
    return uploadGuidelineFile({}, data)
  }
  beforeEach(() => {
    storage.upload.mockResolvedValue({ error: null })
    storage.remove.mockResolvedValue({ error: null })
    storage.from.mockReturnValue({
      upload: storage.upload,
      remove: storage.remove
    })
    storage.service.mockReturnValue({ storage: { from: storage.from } })
    rpc.mockImplementation(async (_fn: string, args: { file: string }) => ({
      data: `${tenant}/${args.file}.pdf`,
      error: null
    }))
  })

  it('stores the bytes privately, then registers them for the session workspace', async () => {
    expect(await upload()).toEqual({
      message: 'Uploaded. It is kept private to your workspace.'
    })
    expect(storage.from).toHaveBeenCalledWith('brand-guidelines')
    const [path, , options] = storage.upload.mock.calls[0]!
    expect(path).toMatch(new RegExp(`^${tenant}/[0-9a-f-]{36}\\.pdf$`))
    expect(options).toEqual({ contentType: 'application/pdf', upsert: false })
    expect(rpc).toHaveBeenCalledWith('add_guideline_file', {
      t: tenant,
      file: path.slice(tenant.length + 1, -4),
      name: 'My guide.pdf',
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      bytes: expect.any(Number),
      pages: 3
    })
    expect(storage.remove).not.toHaveBeenCalled()
    expect(revalidatePath).toHaveBeenCalledWith('/brand')
  })

  it('refuses staff and a bad file before anything is stored', async () => {
    expect(await upload(pdf(21))).toEqual({
      error: pdfRefusal('too_many_pages', 21)
    })
    expect(await upload(new File(['hello'], 'a.pdf'))).toEqual({
      error: pdfRefusal('not_pdf')
    })
    signedInAs('staff')
    expect(await upload()).toEqual({
      error: 'Only the owner or an admin can change brand guidelines.'
    })
    expect(storage.upload).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('removes the bytes again when the database refuses the file', async () => {
    fail('PT409', 'same_file')
    expect(await upload()).toEqual({ error: 'You already uploaded this file.' })
    expect(storage.remove).toHaveBeenCalledWith([
      storage.upload.mock.calls[0]![0]
    ])
    fail('PT409', 'too_many_files')
    expect(await upload()).toEqual({
      error: 'You have 3 files, the most we keep. Remove one first.'
    })
    fail('42501')
    expect(await upload()).toEqual({
      error: 'Only the owner or an admin can change brand guidelines.'
    })
    expect(storage.remove).toHaveBeenCalledTimes(3)
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it('registers nothing when the upload fails or storage is unavailable', async () => {
    storage.upload.mockResolvedValueOnce({ error: { message: 'x' } })
    expect(await upload()).toEqual({
      error: 'We could not upload the file. Try again.'
    })
    storage.service.mockReturnValueOnce(null)
    expect(await upload()).toEqual({
      error: 'Uploads are not available just now. Try again later.'
    })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('removes a file, then its bytes', async () => {
    rpc.mockResolvedValueOnce({ data: `${tenant}/f.pdf`, error: null })
    expect(await removeGuidelineFile({}, form({ id: exampleId }))).toEqual({
      message: 'Removed.'
    })
    expect(rpc).toHaveBeenCalledWith('remove_guideline_file', {
      file: exampleId
    })
    expect(storage.remove).toHaveBeenCalledWith([`${tenant}/f.pdf`])
    expect(revalidatePath).toHaveBeenCalledWith('/brand')
  })

  it('refuses a bad id, staff, and a file already gone', async () => {
    expect(await removeGuidelineFile({}, form({ id: 'x' }))).toEqual({
      error: 'Reload the page and try again.'
    })
    fail('42501')
    expect(
      (await removeGuidelineFile({}, form({ id: exampleId }))).error
    ).toMatch(/already gone/)
    signedInAs('staff')
    expect(await removeGuidelineFile({}, form({ id: exampleId }))).toEqual({
      error: 'Only the owner or an admin can change brand guidelines.'
    })
    expect(storage.remove).not.toHaveBeenCalled()
  })
})
