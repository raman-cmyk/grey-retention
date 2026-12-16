import { z } from 'zod'
export const cloneFontInventorySchema = z
  .array(
    z.strictObject({
      family: z.string().min(1).max(100),
      style: z.string().min(1).max(100)
    })
  )
  .min(1)
  .max(3000)
export type CloneFontInventory = z.infer<typeof cloneFontInventorySchema>
/** Same style resolution as the native SDK adapter; a family name alone is insufficient. */
export function availableCloneFont(
  font: { family: string; weight: number; italic: boolean },
  available: CloneFontInventory
) {
  const weight =
    font.weight >= 900
      ? 'black'
      : font.weight >= 800
        ? 'extrabold'
        : font.weight >= 700
          ? 'bold'
          : font.weight >= 600
            ? 'semibold'
            : font.weight >= 500
              ? 'medium'
              : font.weight <= 100
                ? 'thin'
                : font.weight <= 200
                  ? 'extralight'
                  : font.weight <= 300
                    ? 'light'
                    : 'regular'
  return (
    available.find((a) => {
      if (a.family !== font.family) return false
      const s = a.style.toLowerCase().replace(/[^a-z]/g, '')
      return (
        s ===
          (font.italic && weight === 'regular'
            ? 'italic'
            : weight + (font.italic ? 'italic' : '')) ||
        (weight === 'regular' &&
          !font.italic &&
          ['normal', 'book', 'roman'].includes(s))
      )
    }) ?? null
  )
}
