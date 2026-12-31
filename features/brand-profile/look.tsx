import type { ReactNode } from 'react'
import {
  ColorsEditor,
  FontsEditor,
  LogoEditor
} from '@/features/brand-look/editors'
import { FreshAfterUndo, UndoButton } from '@/features/brand-undo/button'
import { undoOf, type Undoable } from '@/features/brand-undo/undoable'
import type { Known } from './known'
import { LogoBox, Row, Rows, Section } from './parts'

/** One row of the card with its Undo at the right edge. */
function WithUndo({
  change,
  of,
  children
}: {
  change: Undoable | null
  of: string
  children: ReactNode
}) {
  return (
    <div className="flex items-start justify-between gap-[var(--space-4)]">
      <div className="min-w-0 flex-1">
        <FreshAfterUndo change={change}>{children}</FreshAfterUndo>
      </div>
      <UndoButton change={change} of={of} />
    </div>
  )
}

/**
 * Look (UI-BRAND-6): the logo, colors and fonts every email and popup uses.
 * GROS fills them from the website; the owner changes any of them here, and
 * his choice wins over every later read.
 */
export function Look({
  known,
  owner,
  undo = [],
  children
}: {
  known: Known
  owner: boolean
  /** What he can undo. */
  undo?: readonly Undoable[]
  /** The email footer and the social profiles. */
  children?: ReactNode
}) {
  const { logo } = known
  // A part that could not be read is never offered for changing.
  const can = (part: string) => owner && !known.unread.includes(part)
  return (
    <>
      <Section title="Logo, colors and fonts">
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
                    <FreshAfterUndo change={undoOf(undo, 'logo', appearance)}>
                      <LogoEditor
                        appearance={appearance}
                        has={!!url}
                        own={!!own}
                      />
                    </FreshAfterUndo>
                  ) : null}
                  {can('logo') ? (
                    <UndoButton
                      change={undoOf(undo, 'logo', appearance)}
                      of={`logo for ${appearance} backgrounds`}
                    />
                  ) : null}
                </div>
              ))}
            </div>
          </Row>
          <Row label="Colors" id="colors">
            <WithUndo
              change={can('colors') ? undoOf(undo, 'colors') : null}
              of="colors"
            >
              <ColorsEditor
                colors={known.colors}
                found={known.siteColors ?? []}
                main={known.mainColor}
                revision={known.colorsRevision ?? 0}
                editable={can('colors')}
              />
            </WithUndo>
          </Row>
          <Row label="Fonts">
            <WithUndo
              change={can('fonts') ? undoOf(undo, 'fonts') : null}
              of="fonts"
            >
              <FontsEditor
                fonts={known.fonts}
                choice={known.fontChoice ?? null}
                editable={can('fonts')}
              />
            </WithUndo>
          </Row>
        </Rows>
      </Section>
      {children}
    </>
  )
}
