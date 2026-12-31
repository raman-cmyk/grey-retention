'use client'

import type { Route } from 'next'
import { useState } from 'react'
import { Sparkles } from 'lucide-react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { bareDocument } from './bare-document'
import { Answer } from './controls'
import { forWords, kindOf } from './first-request'
import from from './from.module.css'
import type { GalleryItem } from './gallery'
import { useNewPopup } from './new-popup'
import { PreviewThumb } from './preview-frame'
import { StudioDialog } from './studio-dialog'
import styles from './studio.module.css'

const kinds = [
  ['best', 'Best for you'],
  ['questions', 'Questions'],
  ['game', 'Games'],
  ['simple', 'Simple']
] as const
type Tab = (typeof kinds)[number][0]
/** "Best for you" is a short list; the other tabs hold the whole library. */
const bestCount = 12

/** Step 1 of 3: every design, already in the brand's look. */
export function PickScreen({
  gallery,
  canEdit
}: {
  gallery: GalleryItem[]
  canEdit: boolean
}) {
  const ordered = [...gallery].sort(
    (a, b) => Number(!!b.recommended) - Number(!!a.recommended)
  )
  const [tab, setTab] = useState<Tab>('best')
  const [picked, setPicked] = useState(ordered[0]?.id ?? '')
  const { answer, pending, make } = useNewPopup()
  const shown =
    tab === 'best'
      ? ordered.slice(0, bestCount)
      : ordered.filter((g) => kindOf(g) === tab)
  const chosen = shown.find((g) => g.id === picked)
  return (
    <StudioDialog
      title="Pick a popup you like"
      step={1}
      size="medium"
      foot={
        <>
          <strong>
            GROS puts your words, photos and code into the one you pick.
          </strong>
          <div className={styles.footActions}>
            <Link
              href={'/popups' as Route}
              scroll={false}
              className={styles.grey}
            >
              Back
            </Link>
            <button
              type="button"
              className={styles.dark}
              disabled={!canEdit || !chosen || pending}
              aria-busy={pending}
              onClick={() => chosen && make(chosen)}
            >
              Use this popup
            </button>
          </div>
        </>
      }
    >
      <div className={styles.tabs} role="group" aria-label="Kinds of popup">
        {kinds
          .filter(
            ([id]) => id === 'best' || ordered.some((g) => kindOf(g) === id)
          )
          .map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={tab === id}
              onClick={() => {
                setTab(id)
                const first =
                  id === 'best'
                    ? ordered[0]
                    : ordered.find((g) => kindOf(g) === id)
                setPicked(first?.id ?? '')
              }}
            >
              {label}
            </button>
          ))}
      </div>
      <Answer error={answer.error} message={answer.message} />
      <ul className={styles.pickGrid} aria-label="Popup styles">
        {shown.map((g) => (
          <li key={g.id}>
            <button
              type="button"
              aria-pressed={g.id === picked}
              aria-label={g.title}
              onClick={() => setPicked(g.id)}
            >
              <span className={styles.pickPicture}>
                <PreviewThumb
                  document={bareDocument(g.preview)}
                  title={`${g.title} preview`}
                  height={280}
                  viewportWidth={700}
                  viewportHeight={600}
                  className={styles.cardPicture}
                />
                {g.recommended ? (
                  <span className={styles.pickBadge}>GROS pick</span>
                ) : null}
              </span>
              <span className={styles.pickWords}>
                <strong>{g.title}</strong>
                {forWords(g)}
              </span>
            </button>
          </li>
        ))}
        {canEdit ? (
          <li>
            <Link
              href={'/popups/new/from' as Route}
              scroll={false}
              className={from.tile}
            >
              <span className={from.icon} aria-hidden="true">
                <Sparkles size={22} />
              </span>
              <strong>Seen one you like?</strong>
              Paste a link or a picture. GROS makes it yours.
            </Link>
          </li>
        ) : null}
      </ul>
    </StudioDialog>
  )
}
