import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { Card } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import { saveBrandSocial, saveDesignFact } from './brand-kit-actions'
import type { BrandDesignSocial, DesignFact } from './brand-kit'
import { socialIconPath, socialPlatforms } from './social-platforms'

export function DesignFactsCard({
  facts,
  owner
}: {
  facts: DesignFact[] | null
  owner: boolean
}) {
  return (
    <Card label="Approved design facts">
      <ActionAnswers>
        <div className="flex flex-col gap-4">
          <h2 className="type-heading">Approved design facts</h2>
          {!facts ? (
            <p>Approved facts are unavailable.</p>
          ) : facts.length === 0 ? (
            <p className="type-caption">No approved facts yet.</p>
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
                      Source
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
            <ActionButton
              action={saveDesignFact}
              kind="outline"
              label="Approve fact"
            >
              <Field label="Fact" name="fact" required maxLength={300} />
              <Field
                label="Source URL"
                name="source_url"
                type="url"
                required
                maxLength={1500}
              />
            </ActionButton>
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
            <p>Social profiles are unavailable.</p>
          ) : socials.length === 0 ? (
            <p className="type-caption">No social profiles yet.</p>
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
            <ActionButton
              action={saveBrandSocial}
              kind="outline"
              label="Save social profile"
            >
              <label className="gros-field-label flex flex-col gap-2">
                Platform
                <select
                  name="platform"
                  required
                  className="gros-input w-full capitalize"
                >
                  {socialPlatforms.map((platform) => (
                    <option key={platform} value={platform}>
                      {platform}
                    </option>
                  ))}
                </select>
              </label>
              <Field
                label="Profile URL"
                name="url"
                type="url"
                required
                maxLength={1500}
              />
              <Field
                label="Icon for a light background"
                name="icon_light"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
              />
              <Field
                label="Icon for a dark background"
                name="icon_dark"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
              />
            </ActionButton>
          )}
        </div>
      </ActionAnswers>
    </Card>
  )
}
