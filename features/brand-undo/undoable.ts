/** UI-BRAND-12: the latest change of one part of Brand, still in place. */
export type Undoable = {
  id: string
  part: 'section' | 'colors' | 'fonts' | 'logo' | 'angle'
  /** The section, the logo's background or the angle; empty for the rest. */
  target: string
  /** The angle's words. */
  label: string | null
}

export const undoOf = (
  changes: readonly Undoable[],
  part: Undoable['part'],
  target = ''
) => changes.find((c) => c.part === part && c.target === target) ?? null
