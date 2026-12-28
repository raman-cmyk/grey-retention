import type { ReactNode } from 'react'
import {
  ColorsEditor,
  FontsEditor,
  LogoEditor
} from '@/features/brand-look/editors'
import type { Known } from './known'
import { LogoBox, Row, Rows, Section } from './parts'

/**
 * Look (UI-BRAND-6): the logo, colors and fonts every email and popup uses.
 * GROS fills them from the website; the owner changes any of them here, and
 * his choice wins over every later read.
 */
export function Look({
  known,
  owner,
  children
}: {
  known: Known
  owner: boolean
  /** The email footer and the social profiles. */
  children?: ReactNode
}) {
  const { logo } = known
  // A part that could not be read is never offered for changing.
  const can = (part: string) => owner && !known.unread.includes(part)
  return (
    <>
      <Section title="Logo, colors and fonts" id="look">
        <Rows>
          <Row label="Logo">
            <div className="flex flex-wrap gap-[var(--space-8)]">
              {(
                [
                  ['light', logo.onLight, logo.ownLight],
                  ['dark', logo.onDark, logo.ownDark]
                ] as const
              ).map(([appearance, url, own]) => (
                <div
                  key={appearance}
                  className="flex flex-col gap-[var(--space-3)]"
                >
                  <LogoBox
                    url={url}
                    dark={appearance === 'dark'}
                    className="h-[132px] w-[300px]"
                  />
                  <p className="type-caption text-[var(--stone)]">
                    {`For ${appearance} backgrounds`}
                    {url ? (own ? ' · Yours' : ' · From your website') : ''}
                  </p>
                  {can('logo') ? (
                    <LogoEditor
                      appearance={appearance}
                      has={!!url}
                      own={!!own}
                    />
                  ) : null}
                </div>
              ))}
            </div>
          </Row>
          <Row label="Colors" id="colors">
            <ColorsEditor
              colors={known.colors}
              revision={known.colorsRevision ?? 0}
              editable={can('colors')}
            />
          </Row>
          <Row label="Fonts">
            <FontsEditor
              fonts={known.fonts}
              choice={known.fontChoice ?? null}
              editable={can('fonts')}
            />
          </Row>
        </Rows>
      </Section>
      {children}
    </>
  )
}
