import { describe, expect, it, vi } from 'vitest'
vi.mock('./edit-action', () => ({ editPopup: vi.fn() }))
import { popupChatTool, popupToolHint } from './editor-chat'

describe('GROS-ASK-002: when the popup chat opens a control by itself', () => {
  it.each([
    ['Change the photo', 'photo'],
    ['please upload a new image', 'photo'],
    ['Can you change my offer please', 'offer'],
    ['Klaviyo list', 'setup'],
    ['edit text', 'text']
  ])('%s', (words, tool) => {
    expect(popupChatTool(words)).toBe(tool)
  })
  it('offers the control when the AI could not make the change', () => {
    expect(popupToolHint('change the discount to 10%')).toBe('offer')
    expect(popupToolHint('change the logo')).toBe('photo')
    expect(popupToolHint('shorter headline')).toBeNull()
  })
  it.each([
    'Change the offer text to “Welcome gift”',
    'make the button bigger and change the discount headline',
    'remove the text on the photo and make the title shorter',
    'update the headline so it says why we ask for consent',
    'add a line about privacy under the button'
  ])('lets GROS read all of: %s', (words) => {
    expect(popupChatTool(words)).toBeNull()
  })
})
