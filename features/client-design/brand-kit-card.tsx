import type { ReactNode } from 'react'
import { buttonClasses } from '@/components/gros/button'
import { cn } from '@/lib/utils'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { Card } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import { saveBrandSocial, saveDesignFact } from './brand-kit-actions'
import type { BrandDesignSocial, DesignFact } from './brand-kit'
import { socialIconPath, socialPlatforms } from './social-platforms'

/** A form that stays closed until the owner asks for it. */
function Closed({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details>
      <summary
        className={cn(
          buttonClasses('outline', 'row'),
          'list-none [&::-webkit-details-marker]:hidden'
        )}
      >
        {label}
      </summary>
      <div className="mt-[var(--space-4)] max-w-[640px]">{children}</div>
    </details>
  )
}

export function DesignFactsCard({
  facts,
  owner
}: {
  facts: DesignFact[] | null
  owner: boolean
}) {
  return (
    <Card label="Claims you can prove">
      <ActionAnswers>
        <div className="flex flex-col gap-4">
          <div
            id="claims"
            className="flex scroll-mt-[var(--space-12)] items-baseline justify-between gap-[var(--space-6)]"
          >
            <h2 className="type-heading">Claims you can prove</h2>
            <p className="type-caption text-right text-[var(--stone)]">
              GROS says a claim only when its proof is here
            </p>
          </div>
          {!facts ? (
            <p>Your claims could not be read just now.</p>
          ) : facts.length === 0 ? (
            <p className="type-body text-[var(--stone)]">No claims yet.</p>
          ) : (
            <ul className="divide-y">
              {facts.map((row) => (
                <li
                  key={row.id}
                  className="flex items-center justify-between gap-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="break-words">{row.fact}</p>
                    <a
                      className="type-caption underline"
                      href={row.source_url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      See the proof
                    </a>
                  </div>
                  {owner && (
                    <ActionButton
                      action={saveDesignFact}
                      kind="quiet"
                      label="Remove"
                      size="row"
                      spokenLabel={row.fact}
                      fields={{ remove: row.id }}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
          {owner && facts && (
            <Closed label="Add a claim">
              <ActionButton
                action={saveDesignFact}
                label="Save claim"
                size="row"
              >
                <Field label="Claim" name="fact" required maxLength={300} />
                <Field
                  label="Link to the proof"
                  name="source_url"
                  type="url"
                  required
                  maxLength={1500}
                />
              </ActionButton>
            </Closed>
          )}
        </div>
      </ActionAnswers>
    </Card>
  )
}

export function BrandSocialsCard({
  socials,
  owner
}: {
  socials: BrandDesignSocial[] | null
  owner: boolean
}) {
  return (
    <Card label="Social profiles">
      <ActionAnswers>
        <div className="flex flex-col gap-4">
          <h2 className="type-heading">Social profiles</h2>
          {!socials ? (
            <p>Your social profiles could not be read just now.</p>
          ) : socials.length === 0 ? (
            <p className="type-body text-[var(--stone)]">No profiles yet.</p>
          ) : (
            <ul className="divide-y">
              {socials.map((row) => (
                <li
                  key={row.id}
                  className="flex items-center justify-between gap-4 py-3"
                >
                  <div className="flex items-center gap-3">
                    {(['light', 'dark'] as const).map(
                      (appearance) =>
                        row[`icon_${appearance}_path`] && (
                          <a
                            key={appearance}
                            className="type-caption underline"
                            href={socialIconPath(row.id, appearance)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {appearance === 'light'
                              ? 'Light icon'
                              : 'Dark icon'}
                          </a>
                        )
                    )}
                    <a
                      href={row.url}
                      target="_blank"
                      rel="noreferrer"
                      className="capitalize underline"
                    >
                      {row.platform}
                    </a>
                  </div>
                  {owner && (
                    <ActionButton
                      action={saveBrandSocial}
                      kind="quiet"
                      label="Remove"
                      size="row"
                      spokenLabel={row.platform}
                      fields={{ remove: row.id }}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
          {owner && socials && (
            <Closed label="Add a profile">
              <ActionButton
                action={saveBrandSocial}
                label="Save social profile"
                size="row"
              >
                <label className="gros-field-label flex flex-col gap-2">
                  Platform
                  <select
                    name="platform"
                    required
                    className="gros-input w-full bg-[var(--mist)] capitalize"
                  >
                    {socialPlatforms.map((platform) => (
                      <option key={platform} value={platform}>
                        {platform}
                      </option>
                    ))}
                  </select>
                </label>
                <Field
                  label="Profile link"
                  name="url"
                  type="url"
                  required
                  maxLength={1500}
                />
                <Field
                  label="Icon for a light background (optional)"
                  name="icon_light"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                />
                <Field
                  label="Icon for a dark background (optional)"
                  name="icon_dark"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                />
              </ActionButton>
            </Closed>
          )}
        </div>
      </ActionAnswers>
    </Card>
  )
}
