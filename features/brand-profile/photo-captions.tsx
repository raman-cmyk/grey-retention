import { photoUse, photoViewWords } from '@/features/photo-tags/labels'
import type { KnownImage } from './known'
import { PhotoButton } from './photo-buttons'

export function ProductPhotoCaption({ image }: { image: KnownImage }) {
  const label = image.photoLabel
  const states = {
    email_or_reference: 'Ready for email',
    reference_only: 'Used as a reference',
    not_product_artwork: 'Not the product itself'
  }
  return (
    <div className="mt-[var(--space-2)]">
      <p className="type-caption break-words">{image.alt ?? 'Product photo'}</p>
      {label ? (
        <details>
          <summary className="type-caption cursor-pointer text-[var(--stone)]">
            {photoViewWords[label.view]} · {states[photoUse(label)]}
          </summary>
          <p className="type-caption">{label.description}</p>
          {label.packagingText.length ? (
            <p className="type-caption">
              Package text · {label.packagingText.join(' · ')}
            </p>
          ) : null}
          {label.promotionalWords.length ? (
            <p className="type-caption">
              Callouts · {label.promotionalWords.join(' · ')}
            </p>
          ) : null}
        </details>
      ) : (
        <p className="type-caption text-[var(--stone)]">
          {image.photoCheckFailed ? 'Could not be checked' : 'Not checked yet'}
        </p>
      )}
    </div>
  )
}

/** UI-BRAND-11: the owner's Hide or Show again under one photo. */
export function HiddenPhotoCaption({
  image,
  owner
}: {
  image: KnownImage
  owner: boolean
}) {
  return (
    <div className="mt-[var(--space-1)] flex min-h-[var(--space-6)] items-center justify-between gap-[var(--space-1)]">
      <span className="type-caption whitespace-nowrap text-[var(--stone)]">
        {image.hidden ? 'Hidden' : ''}
      </span>
      {owner ? (
        <PhotoButton
          url={image.url}
          name={image.alt ?? 'photo'}
          hidden={image.hidden === true}
        />
      ) : null}
    </div>
  )
}
