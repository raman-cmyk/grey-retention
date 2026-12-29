import { describe, expect, it } from 'vitest'
import { playbooks } from './playbooks'
import {
  cardPhotos,
  cardMeta,
  inkOn,
  mailPhotos,
  originalCards,
  sampleBrand,
  searchCards,
  sequenceCards,
  sequenceCardSchema,
  sequenceShelf,
  smallPhoto
} from './sequence-cards'

const saved = (id: string, change: object, revision = 1) => ({
  id,
  revision,
  card: { ...originalCards[id], ...change }
})

describe('photos on the cards', () => {
  it('leaves add-ons, broken addresses and repeats off', () => {
    const at = (name: string) => `https://shop.example/${name}.jpg`
    expect(
      cardPhotos([
        { title: 'Shipping Protection', image_url: at('house') },
        { title: 'Balm', image_url: at('balm') },
        { title: 'Balm, large', image_url: at('balm') },
        { title: 'Soap', image_url: null },
        { title: 'Club', image_url: 'https://shop.example/house.svg?v=1' },
        { title: 'Gift Card', image_url: at('card') },
        { title: 'Oil', image_url: at('oil') }
      ])
    ).toEqual([at('balm'), at('oil')])
  })
})

describe('sequence cards (SEQ-CARDS)', () => {
  it('has a usable original card for every sequence, and none for others', () => {
    expect(Object.keys(originalCards).sort()).toEqual(
      playbooks.map((p) => p.id).sort()
    )
    for (const [id, card] of Object.entries(originalCards))
      expect(sequenceCardSchema.safeParse(card).success, id).toBe(true)
  })

  it('counts messages and days from the sequence itself', () => {
    const by = new Map(sequenceCards().map((c) => [c.id, cardMeta(c)]))
    expect(by.get('product-drop')).toBe('7 messages in 9 days')
    expect(by.get('restock')).toBe('5 messages in 5 days')
    expect(by.get('sale-event')).toBe('7 messages in 5 days')
    expect(by.get('win-back')).toBe('3 messages in 7 days')
  })

  it('shows a saved card, and the original when the saved one is unusable', () => {
    const cards = sequenceCards([
      saved('restock', { name: 'Back again' }, 3),
      saved('bfcm', { theme: 'pink' }),
      { id: 'giveaway', card: null, revision: 4 },
      { id: 'gone-from-the-library', card: {}, revision: 1 }
    ])
    expect(cards).toHaveLength(playbooks.length)
    expect(cards.find((c) => c.id === 'restock')).toMatchObject({
      name: 'Back again',
      revision: 3
    })
    // Put back to its original, with its version still counting.
    expect(cards.find((c) => c.id === 'giveaway')).toMatchObject({
      name: 'Giveaway',
      revision: 4,
      changed: false
    })
    // Its version is kept, so the admin can still save over it.
    expect(cards.find((c) => c.id === 'bfcm')).toMatchObject({
      name: 'Black Friday',
      theme: 'forest',
      revision: 1
    })
  })

  it('keeps four cards first, without hidden ones', () => {
    const cards = sequenceCards([saved('restock', { hidden: true })])
    const shelf = sequenceShelf(cards, [
      'bfcm',
      'restock',
      'giveaway',
      'unknown'
    ])
    expect(shelf.cards).toHaveLength(playbooks.length - 1)
    expect(shelf.first.map((c) => c.id)).toEqual([
      'bfcm',
      'giveaway',
      'product-drop',
      'sale-event'
    ])
  })

  it('finds a card by its new name and by the sequence’s own words', () => {
    const cards = sequenceCards([saved('restock', { name: 'Fresh batch' })])
    const ids = (q: string) => searchCards(cards, q).map((c) => c.id)
    expect(ids('fresh batch')).toEqual(['restock'])
    expect(ids('cyber monday')).toEqual(['bfcm'])
    expect(ids('waitlist')).toContain('restock')
    expect(searchCards(cards, '', 'moment')).toHaveLength(7)
  })

  it('draws the chosen picture, else the store’s photos, else the sample', () => {
    const mail = originalCards.restock!.front
    const picture = '6f9619ff-8b86-4d01-b42d-00cf4fc964ff'
    const store = { ...sampleBrand, photos: ['https://a/1', 'https://a/2'] }
    expect(mailPhotos({ ...mail, picture }, store, 0)).toEqual([
      `/api/sequence-cards/picture/${picture}`
    ])
    expect(mailPhotos(mail, store, 3)).toEqual(['https://a/2'])
    expect(mailPhotos({ ...mail, layout: 'grid' }, store, 0)).toHaveLength(4)
    expect(mailPhotos({ ...mail, layout: 'letter' }, store, 0)).toEqual([])
    expect(mailPhotos(mail, sampleBrand, 0)).toEqual([
      '/art/sample-product.svg'
    ])
  })

  it('asks the store for a small photo and refuses unsafe addresses', () => {
    expect(smallPhoto('https://cdn.shopify.com/s/files/jar.jpg?v=1')).toBe(
      'https://cdn.shopify.com/s/files/jar.jpg?v=1&width=480'
    )
    expect(smallPhoto('https://x.example/a")b.jpg')).toBe(
      'https://x.example/a%22)b.jpg'
    )
    expect(smallPhoto('http://x.example/a.jpg')).toBeNull()
    expect(smallPhoto('javascript:alert(1)')).toBeNull()
  })

  it('keeps words readable on any store color', () => {
    expect(inkOn('#12382b')).toBe('#ffffff')
    expect(inkOn('#f5e663')).toBe('#0f1410')
  })
})
