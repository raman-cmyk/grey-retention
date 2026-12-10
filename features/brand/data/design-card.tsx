import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { saveDesignPreferences } from './actions'
import { designChoices, type DesignView } from './design'
import { Select } from './select'

/**
 * BDI-003: Design preferences on the Brand page. The owner (or an admin,
 * as the command) says what leads his emails, how the main photo sits and
 * whether GROS may plan text emails; staff read the same choices without
 * Save. Spacing, corners and buttons live in the Brand book; designs he
 * likes are added under Competitors.
 */
export function DesignCard({
  view,
  editor,
  assistant
}: {
  view: DesignView | null
  /** The owner or an admin: the form's Save. */
  editor: boolean
  assistant: string
}) {
  const title = 'Design preferences'
  const choices = designChoices(assistant)
  return (
    <Card label={title}>
      <div className="flex flex-col gap-[var(--space-5)]">
        <div className="flex flex-col gap-[var(--space-2)]">
          <h2 id="design" className="type-heading scroll-mt-[var(--space-6)]">
            {title}
          </h2>
          <p className="type-body text-[var(--stone)]">
            {`How your emails should look. ${assistant} follows these when it plans and lays out new emails. Text emails already in your plan stay as they are.`}
          </p>
        </div>
        {!view ? (
          <p className="type-body text-[var(--stone)]">
            We could not read your design preferences just now. Open this page
            again in a minute.
          </p>
        ) : editor ? (
          <ActionAnswers>
            <ActionButton
              // A saved choice redraws the form with it (a form keeps the
              // values it was first drawn with after it saves).
              key={`${view.revision}`}
              action={saveDesignPreferences}
              label="Save design preferences"
              kind="outline"
              fields={{ revision: String(view.revision) }}
            >
              <div className="grid gap-[var(--space-4)] sm:grid-cols-3 lg:grid-cols-1 2xl:grid-cols-3">
                <Select
                  id="design-style"
                  label="What comes first"
                  name="style"
                  defaultValue={view.prefs.style}
                >
                  {choices.style.map(([value, words]) => (
                    <option key={value} value={value}>
                      {words}
                    </option>
                  ))}
                </Select>
                <Select
                  id="design-photos"
                  label="Main photo"
                  name="photos"
                  defaultValue={view.prefs.photos}
                >
                  {choices.photos.map(([value, words]) => (
                    <option key={value} value={value}>
                      {words}
                    </option>
                  ))}
                </Select>
                <Select
                  id="design-text-emails"
                  label="Text emails"
                  name="textEmails"
                  defaultValue={view.prefs.textEmails}
                >
                  {choices.textEmails.map(([value, words]) => (
                    <option key={value} value={value}>
                      {words}
                    </option>
                  ))}
                </Select>
              </div>
            </ActionButton>
          </ActionAnswers>
        ) : (
          <dl className="grid gap-[var(--space-3)] sm:grid-cols-3 lg:grid-cols-1 2xl:grid-cols-3">
            {(
              [
                ['What comes first', choices.style, view.prefs.style],
                ['Main photo', choices.photos, view.prefs.photos],
                ['Text emails', choices.textEmails, view.prefs.textEmails]
              ] as const
            ).map(([label, list, value]) => (
              <div key={label} className="flex flex-col gap-[var(--space-1)]">
                <dt className="gros-field-label text-[var(--ink)]">{label}</dt>
                <dd className="type-body text-[var(--stone)]">
                  {(list as readonly (readonly [string, string])[]).find(
                    ([v]) => v === value
                  )?.[1] ?? ''}
                </dd>
              </div>
            ))}
          </dl>
        )}
        {editor ? (
          <div className="flex flex-col gap-[var(--space-3)]">
            <p className="type-body text-[var(--stone)]">
              Spacing, corners and buttons are in your Brand book. To show{' '}
              {assistant} a design you like, add the email under Competitors.
            </p>
            <div className="flex flex-wrap gap-[var(--space-3)]">
              <ButtonLink
                href="/brand/book"
                label="Open Brand book"
                kind="outline"
              />
              <ButtonLink
                href="/inspiration/add"
                label="Add a design you like"
                kind="outline"
              />
            </div>
          </div>
        ) : null}
      </div>
    </Card>
  )
}
