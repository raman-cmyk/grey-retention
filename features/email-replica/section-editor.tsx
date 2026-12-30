'use client'

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Plus, Star, X } from 'lucide-react'
import {
  campaignSectionSchema,
  sectionKinds,
  type CampaignSection
} from './campaign-contract'

export function AddedSections({
  sections,
  busy,
  save
}: {
  sections: CampaignSection[]
  busy: boolean
  save: (sections: CampaignSection[]) => Promise<boolean>
}) {
  return (
    <>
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
    </>
  )
}

export function SectionEditor({
  locations,
  sections,
  busy,
  appearance,
  visible,
  onVisibleChange,
  save
}: {
  locations: { position: number; label: string }[]
  sections: CampaignSection[]
  busy: boolean
  appearance?: 'campaigns'
  visible?: boolean
  onVisibleChange?: (open: boolean) => void
  save: (sections: CampaignSection[]) => Promise<boolean>
}) {
  const [localOpen, setLocalOpen] = useState(false)
  const open = visible ?? localOpen
  const setOpen = onVisibleChange ?? setLocalOpen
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
  const modal = useRef<HTMLDialogElement>(null)
  const headingId = useId()
  useEffect(() => {
    const dialog = modal.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])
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

  const fields = (
    <>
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
    </>
  )
  const artboard = appearance === 'campaigns'
  const reviewTypes = [
    { id: 'quote', label: 'Star quote' },
    { id: 'cards', label: 'Three cards' },
    { id: 'photo', label: 'Photo and quote' },
    { id: 'rating', label: 'Rating summary' }
  ] as const
  return (
    <div className="reference-section-editor">
      {artboard ? null : (
        <AddedSections sections={sections} busy={busy} save={save} />
      )}
      <button
        className="reference-secondary"
        type="button"
        aria-expanded={open}
        disabled={busy || sections.length >= 4}
        onClick={() => setOpen(!open)}
      >
        {artboard ? <Plus size={16} aria-hidden="true" /> : null}
        {open && !artboard ? 'Close section editor' : 'Add a section'}
      </button>
      {artboard ? (
        <dialog
          className="reference-artboard-section-dialog"
          ref={modal}
          aria-labelledby={headingId}
          onCancel={(event) => {
            event.preventDefault()
            event.stopPropagation()
            setOpen(false)
          }}
        >
          {open ? (
            <form onSubmit={(event) => void add(event)}>
              <header>
                <h2 id={headingId}>Add a section</h2>
                <button
                  type="button"
                  className="reference-icon-button"
                  aria-label="Close section editor"
                  onClick={() => setOpen(false)}
                >
                  <X size={20} />
                </button>
              </header>
              <div className="reference-artboard-section-grid">
                <nav aria-label="Section types">
                  {sectionKinds.map((name) => (
                    <button
                      type="button"
                      aria-pressed={kind === name}
                      key={name}
                      onClick={() => {
                        setKind(name)
                        setError('')
                      }}
                    >
                      {name === 'Custom' ? 'Describe your own' : name}
                    </button>
                  ))}
                </nav>
                <div className="reference-artboard-section-content">
                  <div className="reference-artboard-section-heading">
                    <h3>{kind}</h3>
                    {kind === 'Reviews' ? <span>4 designs</span> : null}
                  </div>
                  {kind === 'Reviews' ? (
                    <div
                      className="reference-artboard-layouts"
                      role="group"
                      aria-label="Reviews designs"
                    >
                      {reviewTypes.map(({ id, label }) => (
                        <button
                          type="button"
                          key={id}
                          aria-pressed={reviewLayout === id}
                          onClick={() => {
                            setReviewLayout(id)
                            setError('')
                          }}
                        >
                          <span
                            className={`reference-review-example example-${id}`}
                            aria-hidden="true"
                          >
                            <span>
                              {Array.from({ length: 5 }, (_, i) => (
                                <Star key={i} size={13} fill="currentColor" />
                              ))}
                            </span>
                            <i />
                            <i />
                            <i />
                          </span>
                          <strong>{label}</strong>
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <div className="reference-artboard-section-fields">
                    {fields}
                  </div>
                </div>
                <div className="reference-artboard-places">
                  <h3>Where in your email</h3>
                  <div>
                    {locations.map((location) => (
                      <button
                        type="button"
                        key={location.position}
                        aria-pressed={after === location.position}
                        onClick={() => setAfter(location.position)}
                      >
                        <span>{location.label}</span>
                        <small>
                          {after === location.position
                            ? `${kind} goes here`
                            : 'Add here'}
                        </small>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              {error ? <p role="alert">{error}</p> : null}
              <footer>
                <span>
                  {kind} ·{' '}
                  {
                    locations.find((location) => location.position === after)
                      ?.label
                  }
                </span>
                <button
                  type="submit"
                  className="reference-primary"
                  disabled={busy}
                  aria-busy={busy}
                >
                  Add section
                </button>
              </footer>
            </form>
          ) : null}
        </dialog>
      ) : open ? (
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
          {fields}
          {error ? <p role="alert">{error}</p> : null}
          <button
            className="reference-primary"
            type="submit"
            disabled={busy}
            aria-busy={busy}
          >
            Add section
          </button>
        </form>
      ) : null}
    </div>
  )
}
