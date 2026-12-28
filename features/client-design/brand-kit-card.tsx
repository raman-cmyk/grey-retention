import type { ReactNode } from 'react'
import { buttonClasses } from '@/components/gros/button'
import { cn } from '@/lib/utils'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { Card } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import { saveBrandSocial } from './brand-kit-actions'
import type { BrandDesignSocial } from './brand-kit'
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
