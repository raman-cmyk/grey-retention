/**
 * POP-001: what the template compiler says about an upload. An error
 * blocks saving the version (it could run code, load something unsafe or
 * leave nothing to show); a warning names something changed or dropped;
 * a note explains a conversion (for example hash links becoming the
 * reviewed card runtime).
 */
export type Issue = {
  severity: 'error' | 'warning' | 'note'
  message: string
}

export const hasErrors = (issues: readonly Issue[]) =>
  issues.some((i) => i.severity === 'error')
