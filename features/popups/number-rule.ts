/** POP-EDIT-001: a whole number the owner types, inside its limits. */
export type NumberLimits = { min: number; max: number }

export type TypedNumber =
  { value: number; problem: null } | { value: null; problem: string }

/** What he has typed so far. Nothing outside the limits is ever kept. */
export function typedNumber(
  text: string,
  { min, max }: NumberLimits
): TypedNumber {
  const n = text.trim() === '' ? NaN : Number(text)
  return Number.isInteger(n) && n >= min && n <= max
    ? { value: n, problem: null }
    : { value: null, problem: `A whole number from ${min} to ${max}.` }
}

/** Leaving the field: too much becomes the most, nothing keeps the last one. */
export function settledNumber(
  text: string,
  last: number,
  { min, max }: NumberLimits
): number {
  const n = text.trim() === '' ? NaN : Math.round(Number(text))
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : last
}
