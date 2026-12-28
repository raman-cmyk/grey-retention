import type { CSSProperties } from 'react'
import { ArrowRight, Check } from 'lucide-react'
import {
  cardMeta,
  inkOn,
  mailPhotos,
  type CardBrand,
  type CardMail,
  type SequenceCard
} from './sequence-cards'

/**
 * SEQ-CARDS: the inside of one sequence card. The page, the "Pick a
 * sequence" step and the admin editor put it in their own button or link
 * with the class `sequence-card` and the card's `data-theme`.
 */
function Mail({
  mail,
  brand,
  start,
  className,
  pictures
}: {
  mail: CardMail
  brand: CardBrand
  start: number
  className: string
  /** A picture chosen but not saved yet (the admin editor). */
  pictures?: string | null
}) {
  const photos = mailPhotos(mail, brand, start)
  if (pictures && photos.length) photos[0] = pictures
  const photo = (src: string | undefined, key = 0) => (
    <span
      key={key}
      className="sequence-mail-photo"
      style={{ backgroundImage: `url("${src}")` }}
    />
  )
  const words = (
    <span className="sequence-mail-words">
      <span className="sequence-mail-headline">{mail.headline}</span>
      {mail.body ? (
        <span className="sequence-mail-body">{mail.body}</span>
      ) : null}
      {mail.button && mail.layout !== 'letter' ? (
        <span className="sequence-mail-button">{mail.button}</span>
      ) : null}
    </span>
  )
  const store = <span className="sequence-mail-store">{brand.name}</span>
  return (
    <span className={`sequence-mail ${className}`} data-layout={mail.layout}>
      <span className="sequence-mail-page">
        {mail.layout === 'letter' ? (
          words
        ) : mail.layout === 'grid' ? (
          <>
            {store}
            <span className="sequence-mail-headline">{mail.headline}</span>
            <span className="sequence-mail-photos">{photos.map(photo)}</span>
            {mail.button ? (
              <span className="sequence-mail-button">{mail.button}</span>
            ) : null}
          </>
        ) : mail.layout === 'photo' ? (
          <>
            {store}
            {photo(photos[0])}
            {words}
          </>
        ) : (
          <>
            {mail.layout === 'cover' ? photo(photos[0]) : null}
            {store}
            {words}
            {mail.layout === 'bold' ? photo(photos[0]) : null}
          </>
        )}
      </span>
    </span>
  )
}

export function SequenceCardFace({
  card,
  brand,
  start = 0,
  metaId,
  chosen = false,
  pictures
}: {
  card: SequenceCard
  brand: CardBrand
  /** Its place on the page: neighbors start at different photos. */
  start?: number
  metaId?: string
  chosen?: boolean
  pictures?: { front?: string | null; back?: string | null }
}) {
  const color = {
    '--mail-color': brand.color,
    '--mail-on-color': inkOn(brand.color)
  } as CSSProperties
  return (
    <>
      <span className="sequence-card-top">
        <span className="sequence-card-words">
          <strong>{card.name}</strong>
          <span id={metaId}>{cardMeta(card)}</span>
        </span>
        <span className="sequence-card-arrow" aria-hidden="true">
          {chosen ? <Check size={20} /> : <ArrowRight size={20} />}
        </span>
      </span>
      <span className="sequence-card-mails" style={color} aria-hidden="true">
        <Mail
          mail={card.back}
          brand={brand}
          start={start + 1}
          className="is-back"
          pictures={pictures?.back}
        />
        <Mail
          mail={card.front}
          brand={brand}
          start={start}
          className="is-front"
          pictures={pictures?.front}
        />
        {card.text ? (
          <span className="sequence-card-text">{card.text}</span>
        ) : null}
      </span>
    </>
  )
}
