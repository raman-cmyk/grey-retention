'use client'

import { useState, type FormEvent } from 'react'
import {
  campaignSectionSchema,
  sectionKinds,
  type CampaignSection
} from './campaign-contract'

export function SectionEditor({
  locations,
  sections,
  busy,
  save
}: {
  locations: { position: number; label: string }[]
  sections: CampaignSection[]
  busy: boolean
  save: (sections: CampaignSection[]) => Promise<boolean>
}) {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<CampaignSection['kind']>('Reviews')
  const [after, setAfter] = useState(locations.at(-1)?.position ?? 0)
  const [heading, setHeading] = useState('')
  const [body, setBody] = useState('')
  const [image, setImage] = useState('')
  const [reviewLayout, setReviewLayout] =
    useState<NonNullable<CampaignSection['reviewLayout']>>('quote')
  const [rating, setRating] = useState('')
  const [link, setLink] = useState('')
  const [cta, setCta] = useState('')
  const [error, setError] = useState('')
  if (!locations.length) return null

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const parsed = campaignSectionSchema.safeParse({
      kind,
      after,
      heading,
      body,
      image:
        (kind === 'Big image' ||
          (kind === 'Reviews' && reviewLayout === 'photo')) &&
        image
          ? image
          : undefined,
      reviewLayout: kind === 'Reviews' ? reviewLayout : undefined,
      rating:
        kind === 'Reviews' &&
        ['quote', 'rating'].includes(reviewLayout) &&
        rating
          ? Number(rating)
          : undefined,
      link: link || undefined,
      cta: cta || undefined
    })
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the section fields.')
      return
    }
    setError('')
    if (!(await save([...sections, parsed.data]))) return
    setOpen(false)
    setHeading('')
    setBody('')
    setImage('')
    setRating('')
    setLink('')
    setCta('')
  }

  return (
    <div className="reference-section-editor">
      {sections.map((section, index) => (
        <div
          className="reference-section-item"
          key={`${index}:${section.heading}`}
        >
          <span>{section.heading}</span>
          <button
            className="reference-secondary"
            type="button"
            disabled={busy}
            aria-label={`Remove ${section.heading}`}
            onClick={() => void save(sections.filter((_, i) => i !== index))}
          >
            Remove
          </button>
        </div>
      ))}
      <button
        className="reference-secondary"
        type="button"
        aria-expanded={open}
        disabled={busy || sections.length >= 4}
        onClick={() => setOpen((shown) => !shown)}
      >
        {open ? 'Close section editor' : 'Add a section'}
      </button>
      {open ? (
        <form
          aria-label="Add an email section"
          onSubmit={(event) => void add(event)}
        >
          <label>
            Section type
            <select
              value={kind}
              onChange={(event) =>
                setKind(event.target.value as CampaignSection['kind'])
              }
            >
              {sectionKinds.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          {kind === 'Reviews' ? (
            <label>
              Review layout
              <select
                value={reviewLayout}
                onChange={(event) =>
                  setReviewLayout(event.target.value as typeof reviewLayout)
                }
              >
                <option value="quote">Star quote</option>
                <option value="cards">Three cards</option>
                <option value="photo">Photo and quote</option>
                <option value="rating">Rating summary</option>
              </select>
            </label>
          ) : null}
          <label>
            Place after
            <select
              value={after}
              onChange={(event) => setAfter(Number(event.target.value))}
            >
              {locations.map((location) => (
                <option key={location.position} value={location.position}>
                  {location.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Heading
            <input
              required
              value={heading}
              maxLength={120}
              onChange={(event) => setHeading(event.target.value)}
            />
          </label>
          <label>
            {kind === 'Reviews'
              ? reviewLayout === 'cards'
                ? 'Three verified reviews, separated by blank lines'
                : 'Verified review and attribution'
              : 'Section copy'}
            <textarea
              rows={3}
              value={body}
              maxLength={1000}
              onChange={(event) => setBody(event.target.value)}
            />
          </label>
          {kind === 'Reviews' && ['quote', 'rating'].includes(reviewLayout) ? (
            <label>
              Verified rating out of 5
              <input
                type="number"
                min={1}
                max={5}
                step={0.1}
                required={reviewLayout === 'rating'}
                value={rating}
                onChange={(event) => setRating(event.target.value)}
              />
            </label>
          ) : null}
          {kind === 'Big image' ||
          (kind === 'Reviews' && reviewLayout === 'photo') ? (
            <label>
              Brand image URL
              <input
                type="url"
                required
                value={image}
                onChange={(event) => setImage(event.target.value)}
              />
            </label>
          ) : null}
          <label>
            Button destination (optional)
            <input
              type="url"
              value={link}
              onChange={(event) => setLink(event.target.value)}
            />
          </label>
          {link ? (
            <label>
              Button text
              <input
                value={cta}
                maxLength={48}
                onChange={(event) => setCta(event.target.value)}
              />
            </label>
          ) : null}
          {error ? <p role="alert">{error}</p> : null}
          <button className="reference-primary" type="submit" disabled={busy}>
            Add section
          </button>
        </form>
      ) : null}
    </div>
  )
}
