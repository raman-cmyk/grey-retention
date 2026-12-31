import type { Known, KnownImage, KnownProduct } from './known'
import { photoViewWords } from '@/features/photo-tags/labels'

/** UI-BRAND-12: which products and photos a filter and a search leave. */
const flat = (text: string) =>
  text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()

/** Every word he typed is somewhere in the text, in any order. */
export function matches(
  query: string,
  ...texts: (string | null | undefined)[]
) {
  const all = flat(texts.filter(Boolean).join(' '))
  return flat(query)
    .split(/\s+/)
    .every((word) => all.includes(word))
}

export const productFilters = [
  { key: 'all', label: 'All', has: () => true },
  {
    key: 'first',
    label: 'Pushed first',
    has: (p: KnownProduct) => !!p.pushedFirst
  },
  {
    key: 'hidden',
    label: 'Hidden',
    has: (p: KnownProduct) => p.hiddenReason === 'owner_hidden'
  },
  {
    key: 'sold_out',
    label: 'Sold out',
    has: (p: KnownProduct) => p.stock !== null && p.stock <= 0
  }
] as const
export type ProductFilter = (typeof productFilters)[number]['key']

export const photoKindsShown = [
  { key: 'own', label: 'Yours', title: 'Your images' },
  {
    key: 'product',
    label: 'Product',
    title: 'Product photos',
    none: 'No product photos found yet.'
  },
  {
    key: 'lifestyle',
    label: 'Lifestyle',
    title: 'Lifestyle photos',
    none: 'No lifestyle photos found on your website yet.'
  },
  {
    key: 'customer',
    label: 'Customer',
    title: 'Customer photos',
    none: 'No photos from customer reviews found yet.'
  },
  { key: 'cutouts', label: 'Cut-outs', title: 'Cut-outs' }
] as const
export type PhotoKind = (typeof photoKindsShown)[number]['key']
export type PhotoFilter = 'all' | PhotoKind | 'hidden'

export type PhotoGroup = {
  key: PhotoKind
  label: string
  title: string
  none?: string
  images: KnownImage[]
}

/** The photos by kind, in the page's order; his own only when he has some. */
export const photoGroups = (
  images: Known['images'],
  cutouts: readonly KnownImage[]
): PhotoGroup[] =>
  photoKindsShown
    .map((kind) => ({
      ...kind,
      images: [...(kind.key === 'cutouts' ? cutouts : (images[kind.key] ?? []))]
    }))
    .filter((g) => g.key !== 'own' || g.images.length > 0)

/** What a photo shows, in the words GROS and the store have for it. */
const photoMatches = (query: string, image: KnownImage) =>
  matches(
    query,
    image.alt,
    image.photoLabel && photoViewWords[image.photoLabel.view],
    image.photoLabel?.description,
    ...(image.photoLabel?.packagingText ?? []),
    ...(image.photoLabel?.promotionalWords ?? [])
  )

export const foundPhotos = (
  groups: readonly PhotoGroup[],
  filter: PhotoFilter,
  query: string
): PhotoGroup[] =>
  groups
    .filter((g) => filter === 'all' || filter === 'hidden' || g.key === filter)
    .map((g) => ({
      ...g,
      images: g.images.filter(
        (i) => (filter !== 'hidden' || i.hidden) && photoMatches(query, i)
      )
    }))
    .filter((g) => g.images.length)
