import { FileText } from 'lucide-react'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { ListRow, RowList } from '@/components/gros/list-row'
import { formatBytes } from '@/features/email-import/limits'
import { formatBrandDate } from '@/lib/brand-time'
import { removeGuidelineFile, uploadGuidelineFile } from './actions'
import { GuidelineInput } from './guideline-input'
import {
  guidelineLimits,
  readingWords,
  type GuidelinesView
} from './guidelines'

/**
 * BDI-004: Brand guidelines on the Brand page. The owner (or an admin, as
 * the commands) uploads the PDF his designer made and removes old ones;
 * staff see the same list without Upload or Remove. The files are kept
 * private. BDI-004b: the AI reads them after each change, and the card
 * says where that read stands.
 */

function Thumb() {
  return (
    <span
      aria-hidden
      className="gros-thumb flex shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--mist)] text-[var(--stone)]"
    >
      <FileText size={18} />
    </span>
  )
}

const pagesWords = (n: number) => `${n} ${n === 1 ? 'page' : 'pages'}`

export function GuidelinesCard({
  view,
  editor,
  assistant,
  timezone
}: {
  view: GuidelinesView | null
  /** The owner or an admin: Upload and Remove. */
  editor: boolean
  assistant: string
  timezone: string
}) {
  const title = 'Brand guidelines'
  const full = !!view && view.files.length >= guidelineLimits.files
  return (
    <Card label={title}>
      <div className="flex flex-col gap-[var(--space-5)]">
        <ActionAnswers>
          <div className="flex flex-col gap-[var(--space-2)]">
            <h2
              id="guidelines"
              className="type-heading scroll-mt-[var(--space-6)]"
            >
              {title}
            </h2>
            <p className="type-body text-[var(--stone)]">
              {`The PDF your designer made: logo rules, colors, fonts and voice. It stays private to your workspace. ${assistant} reads what it says about your voice, your customers and what you sell. Colors, fonts and logo rules are not read from it yet.`}
            </p>
          </div>
          {!view ? (
            <p className="type-body text-[var(--stone)]">
              We could not read your brand guidelines just now. Open this page
              again in a minute.
            </p>
          ) : (
            <>
              {view.files.length === 0 ? (
                <p className="type-body text-[var(--stone)]">
                  No guidelines uploaded yet.
                </p>
              ) : (
                <RowList label={title}>
                  {view.files.map((f) => (
                    <ListRow
                      key={f.id}
                      wrap
                      thumbnail={<Thumb />}
                      title={f.name}
                      details={[
                        pagesWords(f.pages),
                        formatBytes(f.bytes),
                        `Added ${formatBrandDate(f.addedAt, timezone) ?? ''}`.trim()
                      ]}
                      end={
                        editor ? (
                          <ActionButton
                            action={removeGuidelineFile}
                            label="Remove"
                            spokenLabel={`Remove: ${f.name}`}
                            kind="outline"
                            size="row"
                            fields={{ id: f.id }}
                          />
                        ) : null
                      }
                    />
                  ))}
                </RowList>
              )}
              {view.reading && view.files.length ? (
                <p className="type-body" role="status">
                  {readingWords(
                    view.reading,
                    assistant,
                    view.reading.state === 'read'
                      ? formatBrandDate(view.reading.at, timezone)
                      : null,
                    view.files.length
                  )}
                </p>
              ) : null}
              {editor && full ? (
                <p className="type-body text-[var(--stone)]">
                  {`You have ${guidelineLimits.files} files, the most we keep. Remove one to upload another.`}
                </p>
              ) : editor ? (
                <ActionButton
                  action={uploadGuidelineFile}
                  label="Upload guidelines"
                  kind="outline"
                >
                  <GuidelineInput
                    id="guidelines-file"
                    help={`A PDF up to 4 MB and ${guidelineLimits.pages} pages, without a password. Longer? Save the pages about your logo, colors, fonts and voice as a new PDF.`}
                  />
                </ActionButton>
              ) : null}
            </>
          )}
        </ActionAnswers>
        {editor ? (
          <div className="flex flex-col items-start gap-[var(--space-3)]">
            <p className="type-body text-[var(--stone)]">
              Logo files and photos go in your brand assets.
            </p>
            <ButtonLink
              href="/brand/assets"
              label="Open brand assets"
              kind="outline"
            />
          </div>
        ) : null}
      </div>
    </Card>
  )
}
