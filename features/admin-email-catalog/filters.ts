import {
  industries,
  industryName,
  offerTypes,
  seasons
} from '@/features/intelligence/taxonomy'
import {
  backgrounds,
  catalogEmailTypes,
  catalogOrigins,
  formats,
  heroTypes,
  mechanics,
  originNames,
  pricePoints,
  sendTypes,
  sequenceRoles,
  tones,
  urgencies,
  visualStyles
} from './contracts'

/**
 * ADM-EMAIL-CATALOG-004: the email library filters. Each one reads a field of
 * the email profile, so the owner can narrow the library the way a
 * recommendation does, for example "Halloween, percent off, flow emails with
 * a countdown, 4/5 design or better". Niche, type and stage go to the search
 * command as before; every other filter is a JSON containment match on the
 * labels (`labels @> {"season":"halloween","mechanics":["countdown"]}`), so a
 * list field such as mechanics matches when it includes the chosen value.
 */
type Option = { value: string; label: string }
export type FilterDef = {
  key: string
  /** The labels field it matches. */
  field: string
  /** Shown as the empty option, such as "Any season". */
  all: string
  aria: string
  options: readonly Option[]
  /** A list field (mechanics) matches when it contains the value. */
  list?: boolean
  /** Shown under "More filters" instead of the first row. */
  more?: boolean
}

const words = (key: string) => key.replaceAll('_', ' ')
const opts = (values: readonly string[], skip: readonly string[] = []) =>
  values
    .filter((value) => !skip.includes(value))
    .map((value) => ({ value, label: words(value) }))

export const qualityOptions = [
  { value: '3', label: '3/5 and up' },
  { value: '4', label: '4/5 and up' },
  { value: '5', label: '5/5 only' }
] as const

export const filterDefs: readonly FilterDef[] = [
  {
    key: 'niche',
    field: 'industry',
    all: 'All niches',
    aria: 'Niche',
    options: industries.map((value) => ({ value, label: industryName(value) }))
  },
  {
    key: 'type',
    field: 'emailType',
    all: 'All types',
    aria: 'Email type',
    options: opts(catalogEmailTypes)
  },
  {
    key: 'stage',
    field: 'sequenceRole',
    all: 'Any stage',
    aria: 'Stage',
    options: opts(sequenceRoles, ['unknown'])
  },
  {
    key: 'season',
    field: 'season',
    all: 'Any season',
    aria: 'Season',
    options: opts(seasons)
  },
  {
    key: 'offer',
    field: 'offerType',
    all: 'Any offer',
    aria: 'Offer',
    options: [
      { value: 'none', label: 'no offer' },
      ...opts(offerTypes, ['none'])
    ]
  },
  {
    key: 'send',
    field: 'sendType',
    all: 'Campaign or flow',
    aria: 'Send type',
    options: opts(sendTypes, ['unknown'])
  },
  {
    key: 'format',
    field: 'format',
    all: 'Any format',
    aria: 'Format',
    options: opts(formats),
    more: true
  },
  {
    key: 'style',
    field: 'visualStyle',
    all: 'Any style',
    aria: 'Visual style',
    options: opts(visualStyles),
    list: true,
    more: true
  },
  {
    key: 'mechanic',
    field: 'mechanics',
    all: 'Any mechanic',
    aria: 'Mechanic',
    options: opts(mechanics),
    list: true,
    more: true
  },
  {
    key: 'hero',
    field: 'heroType',
    all: 'Any hero',
    aria: 'Hero image',
    options: opts(heroTypes),
    more: true
  },
  {
    key: 'tone',
    field: 'tone',
    all: 'Any tone',
    aria: 'Tone',
    options: opts(tones),
    list: true,
    more: true
  },
  {
    key: 'background',
    field: 'background',
    all: 'Any background',
    aria: 'Background',
    options: opts(backgrounds),
    more: true
  },
  {
    key: 'price',
    field: 'pricePoint',
    all: 'Any price',
    aria: 'Price point',
    options: opts(pricePoints, ['unknown']),
    more: true
  },
  {
    key: 'urgency',
    field: 'urgency',
    all: 'Any urgency',
    aria: 'Urgency',
    options: opts(urgencies),
    more: true
  }
]

/** Not a label: where the email was collected, stored beside the labels. */
export const originOptions = [...catalogOrigins, 'unknown'].map((value) => ({
  value,
  label: originNames[value]
}))

export type CatalogFilters = {
  q: string
  /** Where the email was collected, or null for any source. */
  origin: string | null
  /** Chosen value per filter key; a missing key means "any". */
  picks: Record<string, string>
  /** Lowest design quality, 1 to 5. */
  quality: number | null
  page: number
}

type Raw = Record<string, string | string[] | undefined>
const one = (raw: Raw, key: string) =>
  typeof raw[key] === 'string' ? raw[key] : undefined

/** Reads the URL; an unknown value is ignored, never trusted. */
export function parseFilters(raw: Raw): CatalogFilters {
  const picks: Record<string, string> = {}
  for (const def of filterDefs) {
    const value = one(raw, def.key)
    if (value && def.options.some((option) => option.value === value))
      picks[def.key] = value
  }
  const quality = Number(one(raw, 'quality'))
  const page = Number(one(raw, 'page'))
  const origin = one(raw, 'source')
  return {
    q: (one(raw, 'q') ?? '').trim().slice(0, 120),
    origin: originOptions.some((option) => option.value === origin)
      ? origin!
      : null,
    picks,
    quality:
      Number.isInteger(quality) && quality >= 1 && quality <= 5
        ? quality
        : null,
    page: Number.isInteger(page) && page >= 1 && page <= 1000 ? page : 1
  }
}

/** Filters the search command already takes as its own arguments. */
const commandKeys = new Set(['niche', 'type', 'stage'])

/** The containment match for every other chosen filter, or null. */
export function labelMatch(filters: CatalogFilters) {
  const match: Record<string, string | string[]> = {}
  for (const def of filterDefs) {
    const value = filters.picks[def.key]
    if (!value || commandKeys.has(def.key)) continue
    match[def.field] = def.list ? [value] : value
  }
  return Object.keys(match).length ? match : null
}

/** Design quality values that pass the chosen minimum, as stored text. */
export function qualityValues(min: number | null) {
  return min
    ? ['1', '2', '3', '4', '5'].filter((value) => Number(value) >= min)
    : null
}

export function activeCount(filters: CatalogFilters, more?: boolean) {
  const picks = filterDefs.filter(
    (def) =>
      filters.picks[def.key] && (more === undefined || !!def.more === more)
  ).length
  return (
    picks +
    (filters.quality && more !== false ? 1 : 0) +
    (filters.origin && more !== true ? 1 : 0)
  )
}

export function filterParams(filters: CatalogFilters, page = 1) {
  const url = new URLSearchParams({ view: 'email-library' })
  if (filters.q) url.set('q', filters.q)
  if (filters.origin) url.set('source', filters.origin)
  for (const def of filterDefs) {
    const value = filters.picks[def.key]
    if (value) url.set(def.key, value)
  }
  if (filters.quality) url.set('quality', String(filters.quality))
  if (page > 1) url.set('page', String(page))
  return url
}
