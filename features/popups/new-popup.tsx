'use client'

import type { Route } from 'next'
import { useState, useTransition } from 'react'
import { ArrowRight, Sparkles } from 'lucide-react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { chooseStyle } from './actions'
import { bareDocument } from './bare-document'
import { Answer } from './controls'
import type { GalleryItem } from './gallery'
import { PreviewThumb } from './preview-frame'
import { forWords, keepFirstRequest, styleForWords } from './first-request'
import from from './from.module.css'
import styles from './studio.module.css'

/** Quick starts under the box: the words GROS gets when one is picked. */
export const starts = [
  ['First-order discount', 'Give new visitors a discount on their first order'],
  ['Learn what they want', 'Ask new visitors what they are looking for'],
  ['Holiday gift', 'Make it feel like a holiday gift'],
  ['Stop people leaving', 'Give people a reason to stay before they leave'],
  ['No discount', 'A simple sign-up with no discount']
] as const

/** Makes a popup from a design; the words, when there are any, go to GROS chat. */
export function useNewPopup() {
  const [answer, setAnswer] = useState<{ error?: string; message?: string }>({})
  const [pending, start] = useTransition()
  const [choosing, setChoosing] = useState<string | null>(null)
  const make = (item: GalleryItem, words = '') => {
    setChoosing(words ? 'words' : item.id)
    start(async () => {
      setAnswer({})
      keepFirstRequest(words)
      try {
        const result = await chooseStyle(item.id, item.version)
        if (result?.error) {
          keepFirstRequest('')
          setAnswer(result)
        }
      } catch (error) {
        // A redirect to the new popup also lands here: let Next handle it.
        if (
          typeof (error as { digest?: unknown })?.digest === 'string' &&
          (error as { digest: string }).digest.startsWith('NEXT_REDIRECT')
        )
          throw error
        keepFirstRequest('')
        setAnswer({ error: 'Your popup could not be made. Try again.' })
      } finally {
        setChoosing(null)
      }
    })
  }
  return { answer, pending, choosing, make }
}

export function NewPopup({
  gallery,
  canEdit
}: {
  gallery: GalleryItem[]
  canEdit: boolean
}) {
  const [words, setWords] = useState('')
  const { answer, pending, choosing, make } = useNewPopup()
  const ordered = [...gallery].sort(
    (a, b) => Number(!!b.recommended) - Number(!!a.recommended)
  )
  const build = () => {
    const item = styleForWords(words, gallery)
    if (item && words.trim()) make(item, words.trim())
  }
  return (
    <>
      <section className={styles.hero} aria-labelledby="new-popup-title">
        <h2 id="new-popup-title">What popup are we building today?</h2>
        <p>
          Pick one or describe it. GROS builds it in your brand and puts it on
          your store.
        </p>
        {canEdit && gallery.length ? (
          <>
            <form
              className={styles.composer}
              onSubmit={(e) => {
                e.preventDefault()
                build()
              }}
            >
              <label className="sr-only" htmlFor="new-popup-words">
                Describe your popup
              </label>
              <textarea
                id="new-popup-words"
                rows={2}
                maxLength={2000}
                value={words}
                disabled={pending}
                placeholder="Describe your popup, like “give new visitors 15% off and ask about their skin”"
                onChange={(e) => setWords(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === 'Enter' &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault()
                    build()
                  }
                }}
              />
              <div className={styles.composerFoot}>
                <span className={styles.knows}>
                  <Sparkles size={16} aria-hidden="true" />
                  GROS knows your brand, photos and codes
                </span>
                <button
                  type="submit"
                  aria-label="Build it"
                  className={styles.roundDark}
                  disabled={pending || !words.trim()}
                  aria-busy={choosing === 'words'}
                >
                  <ArrowRight size={20} aria-hidden="true" />
                </button>
              </div>
            </form>
            <div className={styles.chips}>
              {starts.map(([label, text]) => (
                <button
                  key={label}
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    setWords(text)
                    document.getElementById('new-popup-words')?.focus()
                  }}
                >
                  {label}
                </button>
              ))}
              <Link
                href={'/popups/new/from' as Route}
                scroll={false}
                className={from.chip}
              >
                From a link or picture
              </Link>
            </div>
          </>
        ) : null}
        <Answer error={answer.error} message={answer.message} />
      </section>
      {ordered.length ? (
        <section className={styles.section} aria-labelledby="start-title">
          <div className={styles.sectionHead}>
            <div>
              <h2 id="start-title">Or start with a popup</h2>
              <span>Already in your colors, with your products</span>
            </div>
            {ordered.length > 4 ? (
              <Link href={'/popups/new' as Route} scroll={false}>
                See all
              </Link>
            ) : null}
          </div>
          <ul className={styles.cards} aria-label="Popup styles">
            {ordered.slice(0, 4).map((g) => (
              <li key={g.id}>
                <button
                  type="button"
                  aria-label={`Use this: ${g.title}`}
                  disabled={!canEdit || pending}
                  onClick={() => make(g)}
                >
                  <span className={styles.cardHead}>
                    <span className={styles.cardName}>
                      {g.title}
                      {g.recommended ? (
                        <span className={styles.pick}>GROS pick</span>
                      ) : null}
                    </span>
                    <span className={styles.cardFor}>{forWords(g)}</span>
                  </span>
                  <PreviewThumb
                    document={bareDocument(g.preview)}
                    title={`${g.title} preview`}
                    height={300}
                    viewportWidth={700}
                    viewportHeight={600}
                    className={styles.cardPicture}
                  />
                  {canEdit ? (
                    <span
                      className={styles.useThis}
                      aria-hidden="true"
                      data-button
                      aria-busy={choosing === g.id}
                    >
                      Use this
                    </span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  )
}
