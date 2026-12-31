'use client'

import { useState, type ReactNode } from 'react'
import {
  foundPhotos,
  photoGroups,
  type PhotoFilter,
  type PhotoGroup
} from './browse'
import { FilterBar, Found } from './filter-bar'
import type { Known, KnownImage } from './known'
import { Gallery, imageCount, Quiet, Section } from './parts'
import { HiddenPhotoCaption, ProductPhotoCaption } from './photo-captions'

/** One kind of photo, with what can be said or done under each. */
function Group({ group, owner }: { group: PhotoGroup; owner: boolean }) {
  const { key, title, none, images } = group
  const canHide = key === 'lifestyle' || key === 'customer'
  return (
    <Section
      title={title}
      note={key === 'own' ? undefined : imageCount(images.length)}
    >
      {images.length ? (
        <Gallery
          images={images}
          columns={key === 'product' ? 4 : 6}
          caption={
            key === 'product'
              ? (image) => <ProductPhotoCaption image={image} />
              : canHide && (owner || images.some((i) => i.hidden))
                ? (image) => <HiddenPhotoCaption image={image} owner={owner} />
                : undefined
          }
          whole={key === 'product' || key === 'cutouts'}
        />
      ) : (
        <Quiet>{none}</Quiet>
      )}
    </Section>
  )
}

/** Photos with filters and a search over them (UI-BRAND-12). */
export function PhotoBrowser({
  images,
  cutouts,
  owner,
  add,
  check,
  cutoutsPart
}: {
  images: Known['images']
  cutouts: readonly KnownImage[]
  owner: boolean
  /** The button that adds his own. */
  add: ReactNode
  /** What GROS saw in the photos. */
  check: ReactNode
  /** All the cut-outs, with how many still wait. */
  cutoutsPart: ReactNode
}) {
  const [filter, setFilter] = useState<PhotoFilter>('all')
  const [typed, setTyped] = useState('')
  const query = typed.trim()
  const groups = photoGroups(images, cutouts)
  const total = groups.reduce((n, g) => n + g.images.length, 0)
  const everything = filter === 'all' && !query
  // All the cut-outs come with how many still wait.
  const allCutouts = !query && (filter === 'all' || filter === 'cutouts')
  const shown = everything ? groups : foundPhotos(groups, filter, query)
  const filters: { key: PhotoFilter; label: string; count: number }[] = [
    { key: 'all', label: 'All', count: total },
    ...groups.map((g) => ({
      key: g.key,
      label: g.label,
      count: g.images.length
    })),
    {
      key: 'hidden',
      label: 'Hidden',
      count: groups.flatMap((g) => g.images).filter((i) => i.hidden).length
    }
  ]
  return (
    <>
      <div className="flex items-center justify-between gap-[var(--space-4)]">
        {total ? (
          <FilterBar
            filters={filters}
            filter={filter}
            onFilter={setFilter}
            query={typed}
            onQuery={setTyped}
            search="Search photos"
          />
        ) : null}
        <div className="ml-auto shrink-0 whitespace-nowrap">{add}</div>
      </div>
      {everything ? (
        check
      ) : allCutouts ? null : (
        <Found
          count={shown.reduce((n, g) => n + g.images.length, 0)}
          query={query}
        />
      )}
      {shown.map((group) =>
        group.key === 'cutouts' && allCutouts ? null : (
          <Group key={group.key} group={group} owner={owner} />
        )
      )}
      {allCutouts ? cutoutsPart : null}
    </>
  )
}
