import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/features/email/block-library/crawl-controls', () => ({
  CrawlControls: ({ canChange }: { canChange: boolean }) =>
    canChange ? <button>Crawl emails</button> : null
}))
vi.mock('./block-category-action', () => ({ moveBlockCategory: vi.fn() }))
vi.mock('./actions', () => ({ retireBlock: vi.fn(), fixBlock: vi.fn() }))
import type { BlockLibraryView } from './blocks-read'
import { BlocksScreen, blocksHref } from './blocks-screen'

afterEach(cleanup)

const block = {
  id: '00000000-0000-4000-8000-0000000000e1',
  kind: 'hero' as const,
  family: 'hero_product',
  uses: 12,
  brands: 3,
  emailTypes: ['new_arrival'],
  industries: [],
  failure: null,
  retiredReason: null,
  retiredAt: null,
  retiredBy: null,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-02T00:00:00Z',
  html: '<p>drawn</p>'
}
const view = (over: Partial<BlockLibraryView> = {}): BlockLibraryView => ({
  super: true,
  perPage: 18,
  total: 1,
  counts: { inUse: 40, retired: 2, failed: 5, private: 7 },
  kinds: { hero: 1 },
  blocks: [block],
  ...over
})
const filter = { kind: null, state: 'in_use' as const, page: 1 }

describe('the email block library (ADM-TEMPLATES)', () => {
  it('counts the library and draws each block with how it is used', () => {
    render(<BlocksScreen library={view()} filter={filter} />)
    expect(
      screen.getByRole('button', { name: 'Crawl emails' })
    ).toBeInTheDocument()
    const list = screen.getByRole('list', { name: 'Block list' })
    const item = within(list).getByRole('listitem')
    expect(
      within(item).getByText('Hero: Product hero', { selector: 'p' })
    ).toBeInTheDocument()
    expect(
      within(item).getByText('Used 12 times by 3 brands')
    ).toBeInTheDocument()
    expect(
      within(item).getByTitle(/drawn in a sample brand/)
    ).toBeInTheDocument()
    expect(within(item).getByText('Retire for every store')).toBeInTheDocument()
    expect(within(item).getByText('Move category')).toBeInTheDocument()
    expect(
      screen.getByRole('combobox', { name: 'Section category' })
    ).toBeInTheDocument()
    expect(screen.queryByText('The 20 section types')).toBeNull()
  })

  it('shows a plain admin the library without changes', () => {
    render(<BlocksScreen library={view({ super: false })} filter={filter} />)
    expect(screen.queryByText('Retire for every store')).toBeNull()
    expect(screen.queryByText('Move category')).toBeNull()
  })

  it('shows why a block was retired, and offers it back', () => {
    render(
      <BlocksScreen
        library={view({
          blocks: [
            {
              ...block,
              retiredReason: 'Too busy',
              retiredAt: '2026-12-08T00:00:00Z',
              retiredBy: 'admin@grey-retention.test'
            }
          ]
        })}
        filter={{ ...filter, state: 'retired' }}
      />
    )
    expect(
      screen.getByText(
        /Retired 8 Dec 2026 by admin@grey-retention.test: Too busy/
      )
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /Use it again/ })
    ).toBeInTheDocument()
  })

  it('never offers changes on a failed block', () => {
    render(
      <BlocksScreen
        library={view({ blocks: [{ ...block, failure: 'not_alike' }] })}
        filter={{ ...filter, state: 'failed' }}
      />
    )
    expect(screen.getByText(/Failed: not alike/)).toBeInTheDocument()
    expect(screen.queryByText('Move category')).toBeNull()
  })

  it('pages and filters by link', () => {
    render(
      <BlocksScreen
        library={view({ total: 40 })}
        filter={{ ...filter, kind: 'hero', page: 2 }}
      />
    )
    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument()
    expect(blocksHref({ state: 'retired', kind: 'hero', page: 2 })).toBe(
      '/admin/templates?state=retired&kind=hero&page=2'
    )
    expect(blocksHref({ state: 'in_use' })).toBe('/admin/templates')
  })

  it('says when the library could not be read', () => {
    render(<BlocksScreen library={null} filter={filter} />)
    expect(
      screen.getByText('The block library did not open')
    ).toBeInTheDocument()
  })
})
