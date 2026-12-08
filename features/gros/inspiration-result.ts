/**
 * What GROS's inspiration tool returns (INS-BRK-001), kept under the tool
 * result cap (10,000 characters of JSON) however many brands are followed.
 * A brand the question names keeps its whole breakdown; the others shrink
 * to their headline, then the subjects shrink, then other brands drop out.
 */
export const inspirationBudget = 9000

export type BrandBreakdownRow = {
  brand: string
  website: string
  breakdown: {
    writtenBy: 'ai' | 'facts'
    emailsRead: number
    lastDays: number
    writtenAt: string
    headline: string
    points: { topic: string; text: string }[]
  } | null
}

type Subject = { id: string; subject: string }

const note =
  'Authorized reference subjects and each followed brand’s stored breakdown (worked out from its received emails; writtenBy says whether AI or the numbers wrote it). Repetition does not establish competitor revenue or conversions.'

function named(row: BrandBreakdownRow, question: string) {
  const q = question.toLocaleLowerCase()
  return (
    q.includes(row.website.toLocaleLowerCase()) ||
    (row.brand.length >= 3 && q.includes(row.brand.toLocaleLowerCase()))
  )
}

function headlineOnly(row: BrandBreakdownRow): BrandBreakdownRow {
  return row.breakdown
    ? { ...row, breakdown: { ...row.breakdown, points: [] } }
    : row
}

export function inspirationResult(
  items: Subject[],
  brands: BrandBreakdownRow[] | null,
  question: string | null,
  budget = inspirationBudget
) {
  const size = (value: unknown) => JSON.stringify(value).length
  if (brands === null)
    return {
      items,
      brands: {
        error:
          'Brand breakdowns could not be read just now. Do not treat this as no breakdowns.'
      },
      note
    }
  const asked = question
    ? brands.filter((b) => named(b, question))
    : ([] as BrandBreakdownRow[])
  let others = brands.filter((b) => !asked.includes(b))
  let subjects = items
  let shortened = false
  const build = () => ({
    items: subjects,
    brands: [...asked, ...others],
    ...(shortened
      ? {
          shortened:
            'Some brands show only their headline, or are left out, to fit. Ask about one brand by name for its whole breakdown.'
        }
      : {}),
    note
  })
  if (size(build()) <= budget) return build()
  shortened = true
  others = others.map(headlineOnly)
  while (size(build()) > budget && subjects.length > 5)
    subjects = subjects.slice(0, subjects.length - 5)
  while (size(build()) > budget && others.length) others = others.slice(0, -1)
  if (size(build()) > budget) {
    // Several named brands: the first keeps its points, the rest headlines.
    const [first, ...rest] = asked
    asked.splice(
      0,
      asked.length,
      ...(first ? [first] : []),
      ...rest.map(headlineOnly)
    )
  }
  while (size(build()) > budget && asked.length > 1) asked.pop()
  return build()
}
