import type { ObserverBrand } from '../observer-sheet'
import type { Industry } from '@/features/competitors/intelligence/taxonomy'

export type CuratedBrand = ObserverBrand & {
  captureId: string | null
  name: string
  niche: Industry | null
  emails: number
  lastEmailAt: string | null
}
export type CuratedSelection = {
  view: 'brands' | 'emails' | 'requests'
  search: string
  brand: string | null
  needsNiche: boolean
  emailState: 'active' | 'picks' | 'removed'
  page: number
}
const one = (v: string | string[] | undefined) =>
  (Array.isArray(v) ? v[0] : v) ?? ''
export function curatedSelection(
  params: Record<string, string | string[] | undefined>
): CuratedSelection {
  const view = one(params.view),
    state = one(params.state),
    page = Number(one(params.page))
  return {
    view: view === 'emails' || view === 'requests' ? view : 'brands',
    search: one(params.q).trim().slice(0, 120),
    brand: one(params.brand).trim().toLowerCase() || null,
    needsNiche: one(params.niche) === 'missing',
    emailState: state === 'picks' || state === 'removed' ? state : 'active',
    page: Number.isSafeInteger(page) && page > 0 ? Math.min(page, 1000) : 1
  }
}
export function filterCuratedBrands(
  brands: CuratedBrand[],
  selection: CuratedSelection
) {
  const search = selection.search.toLowerCase()
  return brands
    .filter(
      (b) =>
        (!selection.needsNiche || !b.niche) &&
        (!search ||
          `${b.name} ${b.domain} ${b.niche ?? ''}`
            .toLowerCase()
            .includes(search))
    )
    .sort(
      (a, b) =>
        Number(!!a.niche) - Number(!!b.niche) ||
        a.name.localeCompare(b.name) ||
        a.domain.localeCompare(b.domain)
    )
}
export const adminEmailsPerPage = 24
